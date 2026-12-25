// One definition of the bands, shared by the scale, the map circle and the legend.
export const BANDS = [
  { from: 0, to: 25, status: "Low", color: "#3f9a63", ink: "#256b41" },
  { from: 25, to: 50, status: "Moderate", color: "#e9bd35", ink: "#7a5a00" },
  { from: 50, to: 75, status: "High", color: "#e5812f", ink: "#9a4a08" },
  { from: 75, to: 100, status: "Peak Surge", color: "#c8372d", ink: "#a3241b" },
];

export const bandFor = (score) => BANDS.find((b) => score < b.to) ?? BANDS[BANDS.length - 1];

export const CATEGORY = {
  transit: { label: "Stations", one: "station", many: "stations", color: "#00677a" },
  market: { label: "Malls and markets", one: "mall or market", many: "malls and markets", color: "#7b3f86" },
  commercial: { label: "Shops and offices", one: "shop or office", many: "shops and offices", color: "#6b7f89" },
};

export const formatDistance = (m) => (m < 1000 ? `${m} m` : `${(m / 1000).toFixed(1)} km`);
