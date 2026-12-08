// Pure TypeScript Code 128 (Set B) SVG barcode generator.
// Encoding table from ISO/IEC 15417 (11-module bar/space widths per symbol, Stop = 13 modules).
const CODE128_PATTERNS: string[] = [
      '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213',
      '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132',
      '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211',
      '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
      '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331',
      '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111',
      '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214',
      '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
      '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141',
      '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141',
      '114131', '311141', '411131', '211412', '211214', '211232', '2331112',
];

const START_B = 104;
const STOP_CODE = 106;

/**
 * Renders a Code 128B barcode as an inline SVG string (black bars on white/transparent background).
 */
export function renderCode128Svg(text: string, height = 42): string {
      const clean = (text || '0').replace(/[^\x20-\x7E]/g, '-');
      const codes: number[] = [START_B];
      let checksum = START_B;

      for (let i = 0; i < clean.length; i++) {
            const val = clean.charCodeAt(i) - 32;
            codes.push(val);
            checksum += val * (i + 1);
      }

      codes.push(checksum % 103);
      codes.push(STOP_CODE);

      const rects: string[] = [];
      let x = 10; // quiet zone
      for (const code of codes) {
            const pattern = CODE128_PATTERNS[code];
            if (!pattern) continue;
            for (let i = 0; i < pattern.length; i++) {
                  const width = Number(pattern[i]);
                  const isBar = i % 2 === 0;
                  if (isBar) {
                        rects.push(`<rect x="${x}" y="0" width="${width}" height="${height}" fill="#000"/>`);
                  }
                  x += width;
            }
      }
      const totalWidth = x + 10;
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalWidth} ${height}" width="100%" height="${height}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Barcode ${clean}">${rects.join('')}</svg>`;
}
