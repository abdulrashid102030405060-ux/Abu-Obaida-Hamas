var CACHE = 'zone-royale-v27';
var ASSETS = ['./', './index.html', './game.js?v=29', './manifest.json', './logo.png', './icon-192.png', './icon-512.png', './assets/trees.glb', './assets/hd_tree.glb', './assets/human_rig.glb', './assets/airplane.glb', './assets/rifle.glb', './assets/jeep.glb', './assets/house.glb', './assets/tree2.glb', './assets/m240.glb', './assets/qbz97.glb', './assets/armor.glb', './assets/sky.hdr', './assets/tex/asphalt_road_diff.jpg', './assets/tex/asphalt_road_nor.jpg', './assets/tex/bark_diff.jpg', './assets/tex/bark_nor.jpg', './assets/tex/brick_wall_bengal_diff.jpg', './assets/tex/brick_wall_bengal_nor.jpg', './assets/tex/dirt_path_diff.jpg', './assets/tex/dirt_path_nor.jpg', './assets/tex/grass_ground_r_diff.jpg', './assets/tex/grass_ground_r_nor.jpg', './assets/tex/grass_ground_r_rough.jpg', './assets/tex/metal_shed_diff.jpg', './assets/tex/metal_shed_nor.jpg', './assets/tex/plaster_white_diff.jpg', './assets/tex/plaster_white_nor.jpg', './assets/tex/roof_clay_diff.jpg', './assets/tex/roof_clay_nor.jpg', './assets/tex/wood_crate_diff.jpg', './assets/tex/wood_crate_nor.jpg', './js/three.min.js', './js/SimplexNoise.js', './js/RGBELoader.js', './js/CopyShader.js', './js/EffectComposer.js', './js/RenderPass.js', './js/ShaderPass.js', './js/SSAOShader.js', './js/SSAOPass.js', './js/GLTFLoader.js'];
self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(ASSETS); }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (e) {
  if (e.request.method !== 'GET') return;
  var url = e.request.url;
  var isNav = e.request.mode === 'navigate' || (url.indexOf('index.html') !== -1);
  var isSwFile = url.indexOf('sw.js') !== -1;
  if (isNav || isSwFile) {
    // always try the network first so updates land on a single refresh
    e.respondWith(fetch(e.request).then(function (res) {
      var copy = res.clone();
      caches.open(CACHE).then(function (c) { c.put(e.request, copy); });
      return res;
    }).catch(function () {
      return caches.match(e.request).then(function (hit) { return hit || caches.match('./index.html'); });
    }));
    return;
  }
  e.respondWith(caches.match(e.request).then(function (hit) {
    if (hit) return hit;
    return fetch(e.request).then(function (res) {
      var copy = res.clone();
      caches.open(CACHE).then(function (c) { c.put(e.request, copy); });
      return res;
    });
  }));
});
