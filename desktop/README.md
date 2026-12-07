# Zone Royale — ডেস্কটপ অ্যাপ

গেমটির আসল ডেস্কটপ অ্যাপ (Electron)। ইন্টারনেট ছাড়াই চলে — সব টেক্সচার, মডেল, three.js সব লোকাল।

## ডাউনলোড (তৈরি অ্যাপ)
রিপোজিটরির `app-build/` ফোল্ডার থেকে সরাসরি ডাউনলোড:
https://github.com/abdulrashid102030405060-ux/Abu-Obaida-Hamas/raw/main/app-build/Zone-Royale-1.0.0.exe
- **Windows:** `Zone Royale 1.0.0.exe` — ডাউনলোড করে ডাবল-ক্লিক, ইনস্টল ছাড়াই চলবে (portable)
- **Linux:** `Zone Royale-1.0.0.AppImage` — `chmod +x` করে চালাও

## নিজে বিল্ড করতে চাইলে
```bash
cd desktop-এ এই ফাইলগুলো এক ফোল্ডারে রাখো:
  main.js, package.json, index.html, game.js, sw.js,
  manifest.json, logo.png, icon-192.png, icon-512.png, assets/, js/
npm install --save-dev electron electron-builder
npx electron-builder --win portable --linux AppImage --publish never
# আউটপুট dist/ ফোল্ডারে
```

## ফোল্ডার কাঠামো
- `main.js` — Electron উইন্ডো লঞ্চার (ফুলস্ক্রিন, মেনুবার ছাড়া)
- `package.json` — বিল্ড কনফিগ (Windows portable + Linux AppImage)

## নোট
- অ্যাপ চালু হলে **Esc দিয়ে মাউস কার্সর ফ্রি** করা যায়, Alt+F4 দিয়ে বন্ধ
- মোবাইলে (Android) গেমটি আগের মতোই ব্রাউজার থেকে "Add to Home screen" দিয়ে অ্যাপের মতো ইনস্টল হয় (PWA, অফলাইনে চলে)
