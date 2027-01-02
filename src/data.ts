/** Default location; change it with setCityDataBase. */
let base = "/data/city";

export const setCityDataBase = (url: string): void => {
  base = url.replace(/\/+$/, "");
};

export const cityDataUrl = (file: string): string => `${base}/${file}`;
