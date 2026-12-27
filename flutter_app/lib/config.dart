import 'package:flutter/foundation.dart';

const cartoKey = String.fromEnvironment('CARTO_KEY');
String get apiBase {
  const url = String.fromEnvironment('API_BASE_URL');
  if (url.isNotEmpty) return url.replaceFirst(RegExp(r'/+$'), '');
  if (!kIsWeb && defaultTargetPlatform == TargetPlatform.android) {
    return 'http://10.0.2.2:8000';
  }
  return 'http://localhost:8000';
}
