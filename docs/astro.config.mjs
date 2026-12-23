import { defineConfig } from 'astro/config';
import { unified } from '@astrojs/markdown-remark';
import mdx from '@astrojs/mdx';
import sitemap from '@astrojs/sitemap';
import pagefind from 'astro-pagefind';
import {
  transformerNotationDiff,
  transformerNotationHighlight,
} from '@shikijs/transformers';

export default defineConfig({
  output: 'static',
  site: 'https://kochetkov-ma.github.io',
  base: '/brewpage-openapi',
  compressHTML: true,
  integrations: [mdx(), sitemap(), pagefind()],
  // Lightning CSS rounds the em values of Tailwind and moves text by fractions of a pixel.
  vite: { build: { cssMinify: false } },
  markdown: {
    processor: unified(),
    shikiConfig: {
      theme: 'catppuccin-mocha',
      wrap: true,
      transformers: [transformerNotationDiff(), transformerNotationHighlight()],
    },
  },
});
