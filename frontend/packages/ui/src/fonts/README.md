# UoG web typography

Roboto Condensed is the Latin typeface specified on PDF page 9 of `docs/UoG Brand/Revised UoG Brand Guideline.pdf`.

The normal and italic variable fonts come from the Google Fonts `ofl/robotocondensed` directory: https://github.com/google/fonts/tree/main/ofl/robotocondensed. The downloaded TTF files were converted to WOFF2 with fontTools without changing their outlines. `OFL.txt` contains their licence. Both Next.js applications self-host these files through `next/font/local`; visitors do not need to contact a font CDN.

The guide also specifies Ethiopia Jiret for Amharic. An approved, web-licensed font file has not been supplied. The language-specific font stack requests Ethiopia Jiret first and uses installed Ethiopic fallbacks until that asset is provided. This fallback does not constitute full typography compliance.
