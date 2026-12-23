/** Choose the higher contrast foreground for an opaque custom Site background. */
export function chromeContrast(background?: string) {
  if (!background || !/^#[a-f0-9]{6}$/i.test(background)) return undefined;
  const linear = (offset: number) => {
    const channel = parseInt(background.slice(offset, offset + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  };
  const luminance = 0.2126 * linear(1) + 0.7152 * linear(3) + 0.0722 * linear(5);
  const darkText = (luminance + 0.05) ** 2 >= 0.0525;
  // Move the hover surface away from the foreground, even around mid-grey.
  return {
    color: darkText ? "#000000" : "#ffffff",
    hover: darkText ? "rgba(255,255,255,.12)" : "rgba(0,0,0,.12)",
  };
}
