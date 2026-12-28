/** The icon sheet is a square grid. Items are in it in the order of items.json. */
export const ICON_SIZE = 32;
export const ICON_COLUMNS = 16;
/** Where an icon is in the sheet, as a CSS background position. */
export const iconPosition = (cell: number) =>
  `${((cell % ICON_COLUMNS) * 100) / (ICON_COLUMNS - 1)}% ${(Math.floor(cell / ICON_COLUMNS) * 100) / (ICON_COLUMNS - 1)}%`;
