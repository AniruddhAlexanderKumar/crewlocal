import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'The Crew People',
    short_name: 'The Crew People',
    description: 'Jobs and crews in Jamshedpur',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    background_color: '#0c0d11',
    theme_color: '#121319',
    icons: [192, 512].map(size => ({
      src: '/app-icons/' + size + '.png',
      sizes: size + 'x' + size,
      type: 'image/png',
      purpose: 'any',
    })),
  };
}
