// Exact screenshot pairs from official appdetails, with decoded widths checked
// on 2026-12-03. Filename dimensions are not treated as measured image sizes.
// Keep the full URL as the key so changed/manual artwork cannot inherit a
// different image's preview. Evidence and byte measurements: docs/ITERATIONS.md.
const screenshots = new Map([
  ['https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1151340/435f03784cc9a2781de9b47fb9b802bcb7023385/ss_435f03784cc9a2781de9b47fb9b802bcb7023385.1920x1080.jpg?t=1796144842', {
    thumbnail: 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1151340/435f03784cc9a2781de9b47fb9b802bcb7023385/ss_435f03784cc9a2781de9b47fb9b802bcb7023385.600x338.jpg?t=1796144842',
    thumbnailWidth: 600, fullWidth: 1920,
    sourceUrl: 'https://store.steampowered.com/api/appdetails?appids=1151340&cc=US&l=english'
  }],
  ['https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1268750/316b281183e7aa7edf411d5ebe83ba85c238c328/ss_316b281183e7aa7edf411d5ebe83ba85c238c328.1920x1080.jpg?t=1796324196', {
    thumbnail: 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1268750/316b281183e7aa7edf411d5ebe83ba85c238c328/ss_316b281183e7aa7edf411d5ebe83ba85c238c328.600x338.jpg?t=1796324196',
    thumbnailWidth: 600, fullWidth: 1920,
    sourceUrl: 'https://store.steampowered.com/api/appdetails?appids=1268750&cc=US&l=english'
  }]
]);

export function screenshotVariantsFor(url) {
  return screenshots.get(url) || null;
}
