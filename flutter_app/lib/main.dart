import 'package:flutter/material.dart';
import 'package:flutter_map/flutter_map.dart';
import 'package:latlong2/latlong.dart';
import 'package:intl/intl.dart';
import 'controller.dart';
import 'config.dart';
import 'density.dart';

const teal = Color(0xff00677a);
void main() => runApp(MaterialApp(
    title: 'BharatPulse',
    debugShowCheckedModeBanner: false,
    theme:
        ThemeData(colorSchemeSeed: teal, scaffoldBackgroundColor: Colors.white),
    home: const Explorer()));

class Explorer extends StatefulWidget {
  const Explorer({super.key});
  @override
  State<Explorer> createState() => _ExplorerState();
}

class _ExplorerState extends State<Explorer> {
  final pulse = PulseController();
  final map = MapController();
  final query = TextEditingController();
  @override
  void dispose() {
    pulse.dispose();
    map.dispose();
    query.dispose();
    super.dispose();
  }

  void select(LatLng p) {
    map.move(p, map.camera.zoom.clamp(13.5, 18).toDouble());
    pulse.analyze(p);
  }

  @override
  Widget build(BuildContext context) => Scaffold(
      body: SafeArea(
          child: ListenableBuilder(
              listenable: pulse,
              builder: (context, _) {
                final wide = MediaQuery.sizeOf(context).width >= 768;
                return Flex(
                    direction: wide ? Axis.horizontal : Axis.vertical,
                    children: [
                      if (wide) SizedBox(width: 350, child: panel()),
                      Expanded(child: mapView()),
                      if (!wide)
                        SizedBox(
                            height: MediaQuery.sizeOf(context).height * .38,
                            child: panel()),
                    ]);
              })));

  Widget mapView() {
    final p = pulse.point;
    final color =
        pulse.result == null ? teal : bandFor(pulse.result!['score']).color;
    return FlutterMap(
        mapController: map,
        options: MapOptions(
            initialCenter: const LatLng(22.5, 79),
            initialZoom: 4,
            minZoom: 3,
            maxZoom: 19,
            onTap: (_, location) {
              query.clear();
              select(location);
            }),
        children: [
          TileLayer(
              urlTemplate: cartoKey.isEmpty
                  ? 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'
                  : 'https://basemaps.cartocdn.com/light_all/{z}/{x}/{y}.png?key=$cartoKey',
              userAgentPackageName: 'com.example.bharat_pulse',
              maxNativeZoom: 19),
          if (p != null)
            CircleLayer(circles: [
              CircleMarker(
                  point: p,
                  radius: 1500,
                  useRadiusInMeter: true,
                  color: color.withAlpha(45),
                  borderColor: color,
                  borderStrokeWidth: 2)
            ]),
          MarkerLayer(markers: [
            for (final Json poi in pulse.result?['pois'] ?? [])
              Marker(
                  point: coordinates(poi),
                  child: IconButton(
                      padding: EdgeInsets.zero,
                      tooltip: poi['name'] ?? poi['category'],
                      icon: Icon(Icons.place,
                          color: categories[poi['category']]?.$2),
                      onPressed: () => ScaffoldMessenger.of(context)
                          .showSnackBar(SnackBar(
                              content: Text(poi['name'] ?? poi['category']))))),
            if (p != null)
              Marker(
                  point: p,
                  child: const Icon(Icons.my_location,
                      color: Colors.black, semanticLabel: 'Selected location'))
          ]),
          Align(
              alignment: Alignment.bottomRight,
              child: ColoredBox(
                  color: Colors.white,
                  child: Text(
                      cartoKey.isEmpty
                          ? ' © OpenStreetMap contributors '
                          : ' © OpenStreetMap contributors · © CARTO ',
                      style: const TextStyle(fontSize: 11))))
        ]);
  }

  Widget panel() {
    final data = pulse.result;
    return ListView(padding: const EdgeInsets.all(18), children: [
      const Row(children: [
        Icon(Icons.monitor_heart, color: teal),
        SizedBox(width: 8),
        Text('BharatPulse',
            style: TextStyle(
                fontSize: 23, fontWeight: FontWeight.w800, color: teal))
      ]),
      const SizedBox(height: 12),
      TextField(
          controller: query,
          textInputAction: TextInputAction.search,
          onSubmitted: pulse.search,
          decoration: InputDecoration(
              hintText: 'Search a locality in India',
              filled: true,
              border: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(16),
                  borderSide: BorderSide.none),
              suffixIcon: IconButton(
                  tooltip: 'Search',
                  icon: const Icon(Icons.search),
                  onPressed: () {
                    FocusScope.of(context).unfocus();
                    pulse.search(query.text);
                  }))),
      const SizedBox(height: 16),
      if (pulse.error != null) ...[
        Text(pulse.error!),
        TextButton(onPressed: pulse.retry, child: const Text('Retry'))
      ] else if (pulse.message != null)
        Text(pulse.message!)
      else if (pulse.hits.isNotEmpty)
        for (final hit in pulse.hits)
          ListTile(
              contentPadding: EdgeInsets.zero,
              title: Text(hit['label']),
              onTap: () {
                query.text = hit['name'];
                select(coordinates(hit));
              })
      else if (data != null)
        ...score(data)
      else ...[
        const Text('How busy is it?',
            style: TextStyle(fontWeight: FontWeight.bold, fontSize: 20)),
        const Text('Tap the map to estimate footfall within 1.5 km.'),
        const SizedBox(height: 16),
        for (final b in bands)
          ListTile(
              dense: true,
              leading: Icon(Icons.circle, color: b.color),
              title: Text(b.label))
      ]
    ]);
  }

  List<Widget> score(Json data) {
    final band = bandFor(data['score']);
    final time = DateTime.parse(data['analyzed_at'])
        .toUtc()
        .add(const Duration(hours: 5, minutes: 30));
    return [
      Text(data['district']?['name'] ?? 'Selected location',
          style: const TextStyle(fontSize: 18, fontWeight: FontWeight.bold)),
      Text("${data['score']} / 100 · ${band.label}",
          style: TextStyle(
              fontSize: 24, color: band.ink, fontWeight: FontWeight.bold)),
      LinearProgressIndicator(value: data['score'] / 100, color: band.color),
      const SizedBox(height: 8),
      Text(
          "${data['mode'] == 'live_proxy' ? 'Live estimate' : 'Baseline estimate'} · ${DateFormat('HH:mm').format(time)} IST"),
      for (final warning in data['warnings'])
        Padding(padding: const EdgeInsets.only(top: 10), child: Text(warning)),
      if (data['poi_counts'] != null)
        for (final entry in categories.entries)
          ListTile(
              leading: Icon(Icons.circle, color: entry.value.$2),
              title: Text(entry.value.$1),
              trailing: Text(NumberFormat.decimalPattern('en_IN')
                  .format(data['poi_counts'][entry.key] ?? 0)))
    ];
  }
}
