import 'package:flutter/material.dart';

const bands = [
  (label: 'Low', color: Color(0xff3f9a63), ink: Color(0xff256b41)),
  (label: 'Moderate', color: Color(0xffe9bd35), ink: Color(0xff7a5a00)),
  (label: 'High', color: Color(0xffe5812f), ink: Color(0xff9a4a08)),
  (label: 'Peak Surge', color: Color(0xffc8372d), ink: Color(0xffa3241b)),
];
({String label, Color color, Color ink}) bandFor(num score) =>
    bands[(score ~/ 25).clamp(0, 3)];
const categories = {
  'transit': ('Stations', Color(0xff00677a)),
  'market': ('Malls and markets', Color(0xff7b3f86)),
  'commercial': ('Shops and offices', Color(0xff6b7f89))
};
