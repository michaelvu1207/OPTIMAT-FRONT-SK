import tailwindcss from '@tailwindcss/vite';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

export default defineConfig({
	plugins: [tailwindcss(), sveltekit()],
	server: {
		fs: { allow: ['infra/lambda/_shared/rider-terminology.ts'] },
		port: 43111,
		strictPort: true
	}
});
