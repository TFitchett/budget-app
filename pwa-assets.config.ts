import { defineConfig, minimal2023Preset } from '@vite-pwa/assets-generator/config';

// The source icon is green edge to edge with the ring inside the maskable safe zone, so no icon
// gets the generator's default padding (0.05 for transparent, 0.3 on white for maskable and Apple).
// Padding there would put a white or clear frame around the green square.
const flush = { padding: 0, resizeOptions: { background: '#15803D', fit: 'contain' as const } };

export default defineConfig({
  headLinkOptions: { preset: '2023' },
  preset: {
    ...minimal2023Preset,
    // The manifest lists 192 and 512 only, so the preset's 64 is left out rather than shipped unused.
    transparent: { ...minimal2023Preset.transparent, sizes: [192, 512], ...flush },
    maskable: { ...minimal2023Preset.maskable, ...flush },
    apple: { ...minimal2023Preset.apple, ...flush },
  },
  images: ['public/icon.svg'],
});
