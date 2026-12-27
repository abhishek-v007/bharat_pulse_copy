import 'dart:async';
import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';
import 'package:latlong2/latlong.dart';
import 'config.dart';

typedef Json = Map<String, dynamic>;
LatLng coordinates(Json data) =>
    LatLng((data['lat'] as num).toDouble(), (data['lon'] as num).toDouble());

class PulseController extends ChangeNotifier {
  final Dio api;
  PulseController({Dio? client})
      : api = client ??
            Dio(BaseOptions(
                baseUrl: apiBase,
                connectTimeout: const Duration(seconds: 100),
                receiveTimeout: const Duration(seconds: 100)));
  CancelToken? _active;
  Timer? _wake;
  LatLng? point;
  Json? result;
  List<Json> hits = [];
  String? message, error;
  VoidCallback? retry;

  void search(String query) {
    final q = query.trim();
    if (q.isEmpty) return;
    point = null;
    retry = () => search(q);
    _load('search', {'q': q}, (data) {
      hits = (data['results'] as List).cast<Json>().toList();
      if (hits.isEmpty) message = 'No places found. Try another locality.';
    });
  }

  void analyze(LatLng location) {
    point = location;
    retry = () => analyze(location);
    _load('analyze', {'lat': location.latitude, 'lon': location.longitude},
        (data) {
      if (data['score'] is! num) throw const FormatException();
      result = data;
    });
  }

  Future<void> _load(
      String path, Json params, void Function(Json) accept) async {
    _active?.cancel();
    _wake?.cancel();
    final token = _active = CancelToken();
    hits = [];
    result = null;
    error = null;
    message = path == 'search' ? 'Searching…' : 'Checking footfall…';
    _wake = Timer(const Duration(seconds: 6), () {
      message = 'Starting the server…';
      notifyListeners();
    });
    notifyListeners();
    try {
      final response = await api.get<Json>('/api/$path',
          queryParameters: params, cancelToken: token);
      if (token.isCancelled) return;
      message = null;
      accept(response.data!);
    } catch (e) {
      if (token.isCancelled) return;
      message = null;
      final body = e is DioException ? e.response?.data : null;
      error = body is Map && body['detail'] is String
          ? body['detail']
          : e is DioException && e.response == null
              ? "Can't reach the server. Check your connection and try again."
              : "The server couldn't answer. Try again in a minute.";
    } finally {
      if (!token.isCancelled) {
        _wake?.cancel();
        notifyListeners();
      }
    }
  }

  @override
  void dispose() {
    _active?.cancel();
    _wake?.cancel();
    api.close();
    super.dispose();
  }
}
