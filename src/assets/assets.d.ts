// Pictures are bundled into the page as data: URLs (scripts/build-web.mjs, loader "dataurl").
declare module '*.webp' {
  const dataUrl: string;
  export default dataUrl;
}
