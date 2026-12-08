import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'CrewLocal',
    short_name: 'CrewLocal',
    description: 'Jobs and crews in Jamshedpur',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    background_color: '#f7f7fb',
    theme_color: '#271647',
    icons: [192, 512].map(size => ({
      src: '/app-icons/' + size + '.png',
      sizes: size + 'x' + size,
      type: 'image/png',
      purpose: 'any',
    })),
  };
}
