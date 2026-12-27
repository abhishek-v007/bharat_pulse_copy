import 'dart:async';
import 'package:bharat_pulse/controller.dart';
import 'package:bharat_pulse/density.dart';
import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:latlong2/latlong.dart';

void main() {
  test('React score thresholds', () {
    expect([0, 24, 25, 50, 75, 100].map((n) => bandFor(n).label),
        ['Low', 'Low', 'Moderate', 'High', 'Peak Surge', 'Peak Surge']);
  });
  test('new selection cancels old analysis and retry preserves coordinates',
      () async {
    final dio = Dio();
    final requests = <RequestOptions>[];
    final first = Completer<void>();
    dio.interceptors.add(InterceptorsWrapper(onRequest: (r, h) {
      requests.add(r);
      if (requests.length == 1) {
        first.complete();
        r.cancelToken!.whenCancel.then(h.reject);
        return;
      }
      if (requests.length == 2) {
        h.reject(DioException(
            requestOptions: r,
            response: Response(
                requestOptions: r,
                statusCode: 422,
                data: {'detail': 'Outside India'})));
        return;
      }
      h.resolve(
          Response(requestOptions: r, data: <String, dynamic>{'score': 62}));
    }));
    final controller = PulseController(client: dio);
    addTearDown(controller.dispose);
    controller.analyze(const LatLng(20, 80));
    await first.future;
    controller.analyze(const LatLng(21, 81));
    await pumpEventQueue();
    expect(requests.first.cancelToken!.isCancelled, true);
    expect(controller.error, 'Outside India');
    controller.retry!();
    await pumpEventQueue();
    expect(requests.last.queryParameters, {'lat': 21, 'lon': 81});
    expect(controller.result?['score'], 62);
    expect(controller.error, isNull);
  });
}
