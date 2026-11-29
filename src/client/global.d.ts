declare module '*.css' {
  const content: Record<string, string>;
  export default content;
}

declare const __DORMEX_IS_PROD__: boolean;
declare const __DORMEX_IS_CLOUD_DEPLOYED__: boolean;

declare const __DORMEX_VITE_APP_ENV__: string;
declare const __DORMEX_VITE_API_BASE_URL__: string;
