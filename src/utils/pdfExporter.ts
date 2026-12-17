import { jsPDF } from 'jspdf';
import autoTable, { type UserOptions } from 'jspdf-autotable';
import { STAG_LOGO_ASPECT, STAG_LOGO_DATA_URL } from '../assets/stagLogoData';
import type {
  AggregatedBeistellteil,
  AggregatedFastener,
  AssemblyBeistellGroup,
  BeistellteilConfig,
  DiffSegment,
  FastenerConfig,
  LieferabstimmungSupplierGroup,
  ParsedBom,
  PdfExportOptions,
  RevisionState,
  RowDiffInfo,
  SavedFilter,
  SortMode,
} from '../types/bom';
import {
  UNASSIGNED_BUYER_ID,
  UNASSIGNED_CATEGORY_ID,
  buildAggregatedBeistellteile,
  buildAggregatedFasteners,
  buildBeistellteileByAssembly,
  buildFlattenedTree,
  buildLieferabstimmungGroups,
  evaluateFilterVisibility,
  formatPhantomContainedPartsText,
  formatQty,
  getBeistellteilNote,
  getBuyerById,
  getCategoryById,
  getExpandedIdsForDepth,
  getItemBuyerId,
  getPhantomContainedParts,
  isItemPhantomAssembly,
  normalizeBeistellConfig,
  roundQty,
} from './bomParser';
import {
  buildExportFileName,
  buildRevisionAwareLieferabstimmung,
  computeTableRowsDiff,
  createInitialRevisionState,
  formatRevisionDisplay,
  getActiveBaselineEntry,
  reconstructBomFromSnapshot,
} from './revisionDiff';

function runAutoTable(doc: jsPDF, opts: UserOptions): void {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const mod = autoTable as any;
  if (typeof mod === 'function') {
    mod(doc, opts);
  } else if (typeof mod?.default === 'function') {
    mod.default(doc, opts);
  } else if (typeof mod?.autoTable === 'function') {
    mod.autoTable(doc, opts);
  } else {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (doc as any).autoTable(opts);
  }
}

/**
 * Ensures strings render cleanly with jsPDF's built-in WinAnsi Helvetica font
 * while preserving German umlauts, ß, ø, ×, °, ±, ², ¼.
 */
function sanitizePdfText(input: string): string {
  if (!input) return '';
  return input
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/[\u203A\u2192]/g, '>')
    .replace(/\u2022/g, '-')
    .replace(/[\u201C\u201D\u201E]/g, '"')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/\u00A0/g, ' ')
    .replace(/[^\x20-\x7E\xA0-\xFF\n]/g, '?');
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return [15, 23, 42];
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return [15, 23, 42];
  return [r, g, b];
}

/**
 * Measures the widest string in a column using jsPDF's exact font metrics so
 * labels like "Befestigungsmaterial" or "Wir (Zukauf / Bestellung)" stay on one line
 * without wasting unnecessary space.
 */
function computeFitColumnWidth(
  doc: jsPDF,
  texts: string[],
  fontSize: number,
  fontStyle: 'normal' | 'bold',
  padMm: number,
  minMm: number,
  maxMm: number
): number {
  doc.setFont('helvetica', fontStyle);
  doc.setFontSize(fontSize);
  let widest = 0;
  for (const t of texts) {
    if (!t) continue;
    const w = doc.getTextWidth(sanitizePdfText(t));
    if (w > widest) widest = w;
  }
  return Math.min(maxMm, Math.max(minMm, Math.ceil(widest + padMm)));
}

const REV_YELLOW_BG: [number, number, number] = [254, 240, 138]; // #FEF08A crisp highlight yellow
const REV_RED_TEXT: [number, number, number] = [220, 38, 38]; // #DC2626 crisp red

/**
 * Draws mixed unchanged (dark) + changed (bold red) text segments inside a jspdf-autotable cell
 * with word wrapping and alignment support.
 */
function drawRichTextInPdfCell(
  doc: jsPDF,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  cell: any,
  segments: DiffSegment[],
  normalColor: [number, number, number],
  normalStyle: 'normal' | 'bold' | 'italic',
  strikethrough = false
): void {
  const fontSize: number = cell.styles.fontSize || 7.6;
  const halign: string = cell.styles.halign || 'left';
  const padLeft: number = cell.padding('left');
  const padRight: number = cell.padding('right');
  const padTop: number = cell.padding('top');
  const availWidth = Math.max(4, cell.width - padLeft - padRight);
  const scale = doc.internal.scaleFactor || 2.83464567;
  const fontMm = fontSize / scale;
  const lineHeight = fontMm * 1.18;

  interface Run {
    text: string;
    changed: boolean;
    width: number;
  }

  const measure = (text: string, changed: boolean): number => {
    doc.setFont('helvetica', changed ? 'bold' : normalStyle);
    doc.setFontSize(fontSize);
    return doc.getTextWidth(text);
  };

  const visualLines: Run[][] = [];
  let currentLine: Run[] = [];
  let currentWidth = 0;

  const pushLine = () => {
    visualLines.push(currentLine);
    currentLine = [];
    currentWidth = 0;
  };

  for (const seg of segments) {
    const cleanText = sanitizePdfText(seg.text);
    const partsByNewline = cleanText.split('\n');
    partsByNewline.forEach((part, nlIdx) => {
      if (nlIdx > 0) pushLine();
      if (!part) return;
      const pieces = part.match(/\S+|\s+/g) || [part];
      for (const piece of pieces) {
        const w = measure(piece, seg.changed);
        if (currentLine.length > 0 && currentWidth + w > availWidth && piece.trim().length > 0) {
          pushLine();
        }
        if (currentLine.length === 0 && piece.trim().length === 0) continue;
        currentLine.push({ text: piece, changed: seg.changed, width: w });
        currentWidth += w;
      }
    });
  }
  if (currentLine.length > 0 || visualLines.length === 0) {
    visualLines.push(currentLine);
  }

  let y = cell.y + padTop + fontMm * 0.85;
  const maxY = cell.y + cell.height - 0.3;

  for (const line of visualLines) {
    if (y > maxY + 0.5) break;
    const totalLineW = line.reduce((s, r) => s + r.width, 0);
    let x = cell.x + padLeft;
    if (halign === 'right') {
      x = cell.x + cell.width - padRight - totalLineW;
    } else if (halign === 'center') {
      x = cell.x + padLeft + Math.max(0, (availWidth - totalLineW) / 2);
    }
    const lineStartX = x;

    for (const run of line) {
      doc.setFont('helvetica', run.changed ? 'bold' : normalStyle);
      doc.setFontSize(fontSize);
      if (run.changed) {
        doc.setTextColor(...REV_RED_TEXT);
      } else {
        doc.setTextColor(...normalColor);
      }
      doc.text(run.text, x, y);
      x += run.width;
    }
    if (strikethrough && totalLineW > 0) {
      doc.setDrawColor(...REV_RED_TEXT);
      doc.setLineWidth(0.24);
      const strikeY = y - fontMm * 0.28;
      doc.line(lineStartX, strikeY, lineStartX + totalLineW, strikeY);
    }
    y += lineHeight;
  }
}

export interface PdfExportContext {
  bom: ParsedBom;
  beistellConfig: BeistellteilConfig;
  fastenerConfig: FastenerConfig;
  includeDoc: boolean;
  savedFilters: SavedFilter[];
  quickSearch: string;
  onlyBeistellteile: boolean;
  bomBuyerFilter?: string | null;
  sortMode: SortMode;
  currentDepthSlider: number;
  expandedIds: Set<string>;
  revisionState?: RevisionState;
}

export function generateSupplierPdf(
  options: PdfExportOptions,
  ctx: PdfExportContext
): void {
  const doc = new jsPDF({
    orientation: options.orientation,
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 12;
  const contentWidth = pageWidth - marginX * 2;

  const effectiveListSort = options.listSortMode ?? ctx.sortMode;
  const revState = ctx.revisionState ?? createInitialRevisionState();
  const revDisplay =
    revState.released && revState.currentRevision.trim()
      ? formatRevisionDisplay(revState.currentRevision)
      : '';
  const baselineEntry = getActiveBaselineEntry(revState);
  const baselineBom = baselineEntry ? reconstructBomFromSnapshot(baselineEntry.snapshot) : null;
  const baselineBeistell = baselineEntry
    ? normalizeBeistellConfig(baselineEntry.snapshot.beistellConfig)
    : null;
  const baselineFastener = baselineEntry ? baselineEntry.snapshot.fastenerConfig : null;
  const baselineIncludeDoc = baselineEntry ? baselineEntry.snapshot.includeDoc : ctx.includeDoc;

  const aggregated: AggregatedBeistellteil[] = buildAggregatedBeistellteile(
    ctx.bom,
    ctx.beistellConfig,
    ctx.includeDoc,
    effectiveListSort,
    options.selectedBuyerIds,
    options.selectedCategoryIds
  );
  const byAssembly: AssemblyBeistellGroup[] = buildBeistellteileByAssembly(
    ctx.bom,
    ctx.beistellConfig,
    ctx.includeDoc,
    effectiveListSort,
    options.byAssemblySummaryLevel,
    options.selectedBuyerIds,
    options.selectedCategoryIds
  );
  const lieferabstimmungGroups: LieferabstimmungSupplierGroup[] = buildLieferabstimmungGroups(
    ctx.bom,
    ctx.beistellConfig,
    ctx.includeDoc,
    effectiveListSort,
    options.lieferabstimmungExplodeAssemblies,
    options.selectedBuyerIds,
    options.selectedCategoryIds
  );
  const fasteners: AggregatedFastener[] = buildAggregatedFasteners(
    ctx.bom,
    ctx.fastenerConfig,
    ctx.beistellConfig,
    ctx.includeDoc,
    effectiveListSort
  );

  const totalBeistellPieces = roundQty(aggregated.reduce((acc, a) => acc + a.totalAnzahl, 0));
  const totalBeistellOccurrences = aggregated.reduce((acc, a) => acc + a.occurrencesCount, 0);
  const totalFastenerPieces = roundQty(fasteners.reduce((acc, f) => acc + f.totalAnzahl, 0));
  const totalLieferParts = lieferabstimmungGroups.reduce((acc, g) => acc + g.uniquePartsCount, 0);
  const totalLieferPieces = roundQty(lieferabstimmungGroups.reduce((acc, g) => acc + g.totalPieces, 0));

  const isFastenerOnlyReport =
    options.includeFastenersList &&
    !options.includeLieferabstimmung &&
    !options.includeAggregatedBeistell &&
    !options.includeByAssemblyBeistell &&
    !options.includeFullBomHighlighted;

  const isLieferabstimmungOnlyReport =
    options.includeLieferabstimmung &&
    !options.includeAggregatedBeistell &&
    !options.includeByAssemblyBeistell &&
    !options.includeFastenersList &&
    !options.includeFullBomHighlighted;

  const fastenerScopeLabel =
    ctx.fastenerConfig.scopeMode === 'all'
      ? 'Alle Positionen (Gesamtsumme ohne Abzug, inkl. Beistell-BG)'
      : ctx.fastenerConfig.scopeMode === 'inside_beistell_bg'
        ? 'Nur innerhalb markierter Beistell-Baugruppen (Vormontage)'
        : 'Nur außerhalb markierter Beistell-Baugruppen';

  const summaryLevelLabel =
    options.byAssemblySummaryLevel > 0
      ? `Aufsummiert bis Ebene ${options.byAssemblySummaryLevel}`
      : 'Alle Einzelpositionen (nicht aufsummiert)';

  const buyerFilterLabel =
    options.selectedBuyerIds === null
      ? 'Alle Einkäufer'
      : options.selectedBuyerIds
          .map((id) =>
            id === UNASSIGNED_BUYER_ID
              ? 'Nicht zugewiesen'
              : getBuyerById(ctx.beistellConfig, id)?.name ?? id
          )
          .join(', ') || 'Keine';

  const categoryFilterLabel =
    options.selectedCategoryIds === null
      ? 'Alle Kategorien'
      : options.selectedCategoryIds
          .map((id) =>
            id === UNASSIGNED_CATEGORY_ID
              ? 'Ohne Kategorie'
              : getCategoryById(ctx.beistellConfig, id)?.name ?? id
          )
          .join(', ') || 'Keine';

  // STAG Corporate Identity Palette (stag.net)
  const primaryDark: [number, number, number] = [24, 23, 22]; // #181716 STAG Anthrazit
  const stagPetrol: [number, number, number] = [0, 145, 142]; // #00918E STAG Petrol
  const stagPetrolDark: [number, number, number] = [0, 110, 108]; // #006E6C
  const stagPetrolSoft: [number, number, number] = [230, 245, 244]; // #E6F5F4
  const beistellBg: [number, number, number] = [220, 252, 231]; // #DCFCE7 klar abgegrenztes Grün für Beistellteile
  const beistellSoft: [number, number, number] = [240, 253, 244]; // #F0FDF4 sanftes Grün
  const beistellText: [number, number, number] = [21, 128, 61]; // #15803D
  const beistellDark: [number, number, number] = [20, 83, 45]; // #14532D
  const beistellBorder: [number, number, number] = [22, 163, 74]; // #16A34A
  const phantomText: [number, number, number] = [107, 114, 128]; // #6B7280 Neutral Gray
  const phantomBg: [number, number, number] = [243, 244, 246]; // #F3F4F6 Subtle Gray Fill
  const slateMuted: [number, number, number] = [102, 107, 107];
  const borderLight: [number, number, number] = [226, 230, 230];
  const bgSubtle: [number, number, number] = [250, 250, 250];

  let cursorY = 10;

  // --- Top Header Banner (STAG Corporate Design with Logo) ---
  const headerH = revDisplay ? 26 : 22;
  doc.setFillColor(255, 255, 255);
  doc.rect(marginX, cursorY, contentWidth, headerH, 'F');
  // Bottom STAG Petrol signature bar
  doc.setFillColor(...stagPetrol);
  doc.rect(marginX, cursorY + headerH - 1.6, contentWidth, 1.6, 'F');

  // STAG Logo top-right
  const logoH = 12.5;
  const logoW = logoH * STAG_LOGO_ASPECT;
  const logoX = pageWidth - marginX - logoW;
  const logoY = cursorY + 2.2;
  try {
    doc.addImage(STAG_LOGO_DATA_URL, 'PNG', logoX, logoY, logoW, logoH);
  } catch {
    // Fallback if image embedding ever fails
  }

  // Title & Project left side
  const titleMaxW = contentWidth - logoW - 10;
  doc.setTextColor(...primaryDark);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13.5);
  const mainTitle = sanitizePdfText(
    isLieferabstimmungOnlyReport
      ? 'LIEFERABSTIMMUNG: TEILE GETRENNT NACH LIEFERANTEN'
      : isFastenerOnlyReport
        ? 'BEFESTIGUNGSMATERIAL - GESAMTÜBERSICHT (SCHRAUBENLISTE)'
        : 'LIEFERANTEN-ÜBERSICHT: BEISTELLTEILE & STÜCKLISTE'
  );
  doc.text(doc.splitTextToSize(mainTitle, titleMaxW)[0] || mainTitle, marginX, cursorY + 7);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(...stagPetrolDark);
  const projText = sanitizePdfText(options.projectTitle || ctx.bom.fileName);
  doc.text(doc.splitTextToSize(projText, titleMaxW)[0] || projText, marginX, cursorY + 12.8);

  if (revDisplay) {
    // Revision printed directly ABOVE Datum on the cover/header!
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.8);
    doc.setTextColor(...primaryDark);
    const revLine = baselineEntry
      ? `Revision: ${revDisplay}   (Vergleichsbasis: ${formatRevisionDisplay(baselineEntry.revision)})`
      : `Revision: ${revDisplay}`;
    doc.text(sanitizePdfText(revLine), marginX, cursorY + 17.6);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.2);
    doc.setTextColor(...slateMuted);
    const subMetaParts = [`Datum: ${options.dateStr}`];
    if (options.orderNumber) subMetaParts.push(`Auftrag / Ref.: ${options.orderNumber}`);
    doc.text(sanitizePdfText(subMetaParts.join('   |   ')), marginX, cursorY + 22.2);
  } else {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.2);
    doc.setTextColor(...slateMuted);
    const subMetaParts = [`Datum: ${options.dateStr}`];
    if (options.orderNumber) subMetaParts.push(`Auftrag / Ref.: ${options.orderNumber}`);
    doc.text(sanitizePdfText(subMetaParts.join('   |   ')), marginX, cursorY + 18.2);
  }

  cursorY += headerH + 4;

  // --- Metadata & Summary Box ---
  if (options.includeSummaryHeader) {
    const metaItems: [string, string][] = [];
    if (revDisplay) {
      metaItems.push(['Revision:', revDisplay]);
    }
    metaItems.push(['Datum:', options.dateStr]);
    if (options.orderNumber) metaItems.push(['Auftrag / Ref.:', options.orderNumber]);
    if (options.supplierName) metaItems.push(['Lieferant:', options.supplierName]);
    if (options.authorName) metaItems.push(['Bearbeiter:', options.authorName]);
    metaItems.push(['Quelldatei:', ctx.bom.fileName]);
    metaItems.push([
      'DOC-Nummern:',
      ctx.includeDoc ? 'Mitberücksichtigt' : 'Ausgeblendet (nur Artikelnummern)',
    ]);
    if (!isFastenerOnlyReport) {
      if (options.includeBuyerColumn || options.includeLieferabstimmung) {
        metaItems.push(['Einkäufer:', buyerFilterLabel]);
      }
      metaItems.push(['Kategorien:', categoryFilterLabel]);
    }
    metaItems.push([
      'Einbauort:',
      options.includeInstallationLocation ? 'Mitgedruckt' : 'Ausgeblendet',
    ]);

    const activeFilterNames = ctx.savedFilters.filter((f) => f.enabled).map((f) => f.name);
    if (activeFilterNames.length > 0) {
      metaItems.push(['Aktive Filter:', activeFilterNames.join(', ')]);
    }

    doc.setFillColor(...bgSubtle);
    doc.setDrawColor(...borderLight);
    doc.setLineWidth(0.3);
    const metaHeight = Math.ceil(metaItems.length / 2) * 5.8 + 6;
    doc.roundedRect(marginX, cursorY, contentWidth, metaHeight, 1.5, 1.5, 'FD');

    const colHalf = contentWidth / 2;
    doc.setFontSize(8.3);
    metaItems.forEach(([label, value], idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const x = marginX + 4 + col * colHalf;
      const y = cursorY + 5.5 + row * 5.8;
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(...slateMuted);
      doc.text(sanitizePdfText(label), x, y);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(...primaryDark);
      const maxValWidth = colHalf - 34;
      const truncated = doc.splitTextToSize(sanitizePdfText(value), maxValWidth)[0] || '';
      doc.text(truncated, x + 28, y);
    });

    cursorY += metaHeight + 4;

    // KPI Cards
    const kpis = isLieferabstimmungOnlyReport
      ? [
          { label: 'Lieferanten / Einkäufer', value: String(lieferabstimmungGroups.length) },
          { label: 'Einzelartikel (summiert)', value: String(totalLieferParts) },
          { label: 'Gesamtstückzahl Einzelteile', value: formatQty(totalLieferPieces) },
          {
            label: 'Baugruppen-Auflösung',
            value: options.lieferabstimmungExplodeAssemblies ? 'Aktiv' : 'Nur Einzelpos.',
          },
        ]
      : isFastenerOnlyReport
        ? [
            { label: 'Befestigungsartikel (eindeutig)', value: String(fasteners.length) },
            {
              label: 'Einbaupositionen gesamt',
              value: String(fasteners.reduce((s, f) => s + f.occurrencesCount, 0)),
            },
            { label: 'Gesamtstückzahl Befestigung', value: formatQty(totalFastenerPieces) },
            { label: 'Filter-Begriffe aktiv', value: String(ctx.fastenerConfig.keywords.length) },
          ]
        : [
            { label: 'Beistell-Artikel (eindeutig)', value: String(aggregated.length) },
            { label: 'Beistell-Positionen', value: String(totalBeistellOccurrences) },
            { label: 'Gesamtstückzahl Beistellung', value: formatQty(totalBeistellPieces) },
            { label: 'Betroffene Baugruppen', value: String(byAssembly.length) },
          ];
    const cardGap = 3;
    const cardW = (contentWidth - cardGap * 3) / 4;
    const cardH = 15;
    const kpiFill: [number, number, number] = isLieferabstimmungOnlyReport
      ? stagPetrolSoft
      : isFastenerOnlyReport
        ? stagPetrolSoft
        : beistellBg;
    const kpiStroke: [number, number, number] = isLieferabstimmungOnlyReport
      ? stagPetrol
      : isFastenerOnlyReport
        ? stagPetrol
        : beistellBorder;
    const kpiValColor: [number, number, number] = isLieferabstimmungOnlyReport
      ? stagPetrolDark
      : isFastenerOnlyReport
        ? stagPetrolDark
        : beistellText;
    const kpiLblColor: [number, number, number] = isLieferabstimmungOnlyReport
      ? primaryDark
      : isFastenerOnlyReport
        ? primaryDark
        : beistellDark;

    kpis.forEach((kpi, idx) => {
      const x = marginX + idx * (cardW + cardGap);
      doc.setFillColor(...kpiFill);
      doc.setDrawColor(...kpiStroke);
      doc.setLineWidth(0.35);
      doc.roundedRect(x, cursorY, cardW, cardH, 1.5, 1.5, 'FD');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(13);
      doc.setTextColor(...kpiValColor);
      doc.text(sanitizePdfText(kpi.value), x + 4, cursorY + 7.5);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(...kpiLblColor);
      doc.text(sanitizePdfText(kpi.label), x + 4, cursorY + 12.5);
    });

    cursorY += cardH + 4;

    if (options.generalNote.trim()) {
      doc.setFillColor(...stagPetrolSoft);
      doc.setDrawColor(153, 213, 212);
      const noteLines = doc.splitTextToSize(
        sanitizePdfText(`Hinweis: ${options.generalNote.trim()}`),
        contentWidth - 8
      );
      const noteH = noteLines.length * 4.5 + 5;
      doc.roundedRect(marginX, cursorY, contentWidth, noteH, 1.5, 1.5, 'FD');
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(...primaryDark);
      doc.text(noteLines, marginX + 4, cursorY + 5);
      cursorY += noteH + 5;
    }

    if (baselineEntry) {
      doc.setFillColor(...REV_YELLOW_BG);
      doc.setDrawColor(202, 138, 4);
      doc.setLineWidth(0.3);
      doc.roundedRect(marginX, cursorY, contentWidth, 7.5, 1.2, 1.2, 'FD');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.8);
      doc.setTextColor(120, 53, 15);
      const legendPrefix = sanitizePdfText(
        `Revisionsvergleich gegen ${formatRevisionDisplay(baselineEntry.revision)}: Gelb markierte Zeilen wurden geändert/ergänzt; geänderte Werte & Textteile sind `
      );
      doc.text(legendPrefix, marginX + 3.5, cursorY + 4.9);
      const prefixW = doc.getTextWidth(legendPrefix);
      doc.setTextColor(...REV_RED_TEXT);
      doc.text('ROT hervorgehoben.', marginX + 3.5 + prefixW, cursorY + 4.9);
      cursorY += 10.5;
    }
  }

  // Helper: wraps autoTable hooks to paint yellow row fills & red per-substring diffs cleanly
  const createDiffTableHooks = (
    rowDiffs: RowDiffInfo[],
    baseDidParseCell?: UserOptions['didParseCell']
  ): Pick<UserOptions, 'didParseCell' | 'willDrawCell' | 'didDrawCell'> => {
    const pendingRichCells = new Map<
      string,
      {
        segments: DiffSegment[];
        normalColor: [number, number, number];
        normalStyle: 'normal' | 'bold' | 'italic';
        strikethrough: boolean;
      }
    >();

    return {
      didParseCell: (data) => {
        if (baseDidParseCell) baseDidParseCell(data);
        if (data.section !== 'body') return;
        const rDiff = rowDiffs[data.row.index];
        if (!rDiff || !rDiff.rowChanged) return;

        data.cell.styles.fillColor = REV_YELLOW_BG;

        const cDiff = rDiff.cells[data.column.index];
        if (rDiff.strikethrough) {
          const fallbackText =
            Array.isArray(data.cell.text) ? data.cell.text.join('\n') : String(data.cell.raw ?? '');
          const segs =
            cDiff && cDiff.segments.length > 0
              ? cDiff.segments
              : fallbackText
                ? [{ text: fallbackText, changed: true }]
                : [];
          if (segs.length > 0) {
            pendingRichCells.set(`${data.row.index}:${data.column.index}`, {
              segments: segs,
              normalColor: REV_RED_TEXT,
              normalStyle: 'bold',
              strikethrough: true,
            });
          }
          return;
        }

        if (cDiff && cDiff.changed) {
          if (cDiff.allChanged) {
            data.cell.styles.textColor = REV_RED_TEXT;
            data.cell.styles.fontStyle = 'bold';
          } else {
            const tc = data.cell.styles.textColor;
            const normalColor: [number, number, number] =
              Array.isArray(tc) && tc.length === 3
                ? [Number(tc[0]), Number(tc[1]), Number(tc[2])]
                : primaryDark;
            const fs = data.cell.styles.fontStyle;
            const normalStyle: 'normal' | 'bold' | 'italic' =
              fs === 'bold' || fs === 'italic' ? fs : 'normal';
            pendingRichCells.set(`${data.row.index}:${data.column.index}`, {
              segments: cDiff.segments,
              normalColor,
              normalStyle,
              strikethrough: false,
            });
          }
        }
      },
      willDrawCell: (data) => {
        if (data.section !== 'body') return;
        const key = `${data.row.index}:${data.column.index}`;
        if (pendingRichCells.has(key)) {
          data.cell.text = [];
        }
      },
      didDrawCell: (data) => {
        if (data.section !== 'body') return;
        const key = `${data.row.index}:${data.column.index}`;
        const rich = pendingRichCells.get(key);
        if (rich) {
          drawRichTextInPdfCell(
            doc,
            data.cell,
            rich.segments,
            rich.normalColor,
            rich.normalStyle,
            rich.strikethrough
          );
        }
      },
    };
  };

  let sectionCounter = 0;

  const drawSectionHeading = (title: string, subtitle?: string) => {
    sectionCounter += 1;
    if (cursorY > pageHeight - 36) {
      doc.addPage();
      cursorY = 14;
    }
    doc.setFillColor(...stagPetrol);
    doc.rect(marginX, cursorY, 2.4, subtitle ? 10 : 6.5, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(...primaryDark);
    doc.text(sanitizePdfText(`${sectionCounter}. ${title}`), marginX + 5, cursorY + 4.8);

    if (subtitle) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(...slateMuted);
      doc.text(sanitizePdfText(subtitle), marginX + 5, cursorY + 9.2);
      cursorY += 13;
    } else {
      cursorY += 9;
    }
  };

  // --- SECTION: Lieferabstimmung (separated by Supplier) ---
  if (options.includeLieferabstimmung) {
    drawSectionHeading(
      'Lieferabstimmung - Teile getrennt nach Lieferanten',
      options.lieferabstimmungExplodeAssemblies
        ? 'Aufsummierte Einzelteile (inkl. aufgelöster Beistell-Baugruppen) getrennt nach Lieferanten & Kategorien.'
        : 'Je Lieferant aufsummierte Positionen ohne Unterteile/Schrauben kompletter Beistell-Baugruppen.'
    );

    const baseLieferGroupsForPdf =
      baselineBom && baselineBeistell
        ? buildLieferabstimmungGroups(
            baselineBom,
            baselineBeistell,
            baselineIncludeDoc,
            effectiveListSort,
            options.lieferabstimmungExplodeAssemblies,
            options.selectedBuyerIds,
            options.selectedCategoryIds
          )
        : null;
    const revLieferGroups = buildRevisionAwareLieferabstimmung(
      lieferabstimmungGroups,
      baseLieferGroupsForPdf,
      revState
    );

    if (revLieferGroups.length === 0) {
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(9);
      doc.setTextColor(...slateMuted);
      doc.text(
        'Keine Einzelteile für die Lieferabstimmung im gewählten Filterumfang vorhanden.',
        marginX + 4,
        cursorY + 3
      );
      cursorY += 10;
    } else {
      // Overview comparison table: Who delivers what at a glance
      const overviewBody = revLieferGroups.map((g, idx) => [
        String(idx + 1),
        sanitizePdfText(g.buyerName),
        sanitizePdfText(g.buyerDescription || '-'),
        sanitizePdfText(
          g.categorySummary.map((c) => `${c.categoryName} (${c.count})`).join(', ')
        ),
        String(g.uniquePartsCount),
        formatQty(g.totalPieces),
      ]);

      runAutoTable(doc, {
        startY: cursorY,
        margin: { left: marginX, right: marginX, bottom: 14 },
        head: [['#', 'Lieferant / Einkäufer', 'Zuständigkeit', 'Enthaltene Kategorien', 'Artikel', 'Gesamt Stk']],
        body: overviewBody,
        theme: 'grid',
        styles: {
          font: 'helvetica',
          fontSize: 8,
          cellPadding: 2,
          textColor: primaryDark,
          lineColor: borderLight,
          lineWidth: 0.2,
        },
        headStyles: {
          fillColor: primaryDark,
          textColor: [255, 255, 255],
          fontStyle: 'bold',
          fontSize: 8,
        },
        columnStyles: {
          0: { cellWidth: 12, halign: 'center' },
          1: { cellWidth: 44, fontStyle: 'bold' },
          4: { cellWidth: 18, halign: 'right', fontStyle: 'bold' },
          5: { cellWidth: 22, halign: 'right', fontStyle: 'bold' },
        },
        didParseCell: (data) => {
          if (data.section === 'body' && data.column.index === 1) {
            const grp = revLieferGroups[data.row.index];
            if (grp) data.cell.styles.textColor = hexToRgb(grp.buyerColor);
          }
        },
      });

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      cursorY = ((doc as any).lastAutoTable?.finalY ?? cursorY) + 7;

      // Baseline map for Lieferabstimmung diffing (supplierKey -> itemKey -> cells)
      const baseLieferBySup = new Map<string, Map<string, string[]>>();
      if (baseLieferGroupsForPdf && baselineBeistell) {
        for (const bg of baseLieferGroupsForPdf) {
          const supKey = bg.buyerId ?? UNASSIGNED_BUYER_ID;
          const m = new Map<string, string[]>();
          bg.items.forEach((it, idx) => {
            const cat = getCategoryById(baselineBeistell, it.categoryId);
            const bez1Label = it.isAssembly
              ? `${it.bezeichnung1 || '-'} [Komplett-BG]`
              : it.bezeichnung1 || '-';
            const row = [
              String(idx + 1),
              sanitizePdfText(cat ? cat.name : 'Ohne Kategorie'),
              sanitizePdfText(it.bauteilnummer || '-'),
              sanitizePdfText(bez1Label),
              sanitizePdfText(it.bezeichnung2 || ''),
              sanitizePdfText(it.beschreibung || ''),
              formatQty(it.totalAnzahl),
            ];
            if (options.includeInstallationLocation) {
              row.push(
                sanitizePdfText(
                  it.usages
                    .map((u) => `Pos ${u.item.objekt} (${formatQty(u.totalAnzahl)} Stk): ${u.parentLabel}`)
                    .join('\n')
                )
              );
            }
            row.push(sanitizePdfText(it.note || ''));
            m.set(it.key, row);
          });
          baseLieferBySup.set(supKey, m);
        }
      }

      // Detailed table per supplier (preserving stable Pos. numbers, bottom-append, & 2-stage strikethrough!)
      revLieferGroups.forEach((group, gIdx) => {
        if (options.lieferabstimmungPageBreakPerSupplier && gIdx > 0) {
          doc.addPage();
          cursorY = 14;
        } else if (cursorY > pageHeight - 42) {
          doc.addPage();
          cursorY = 14;
        }

        const rgb = hexToRgb(group.buyerColor);

        // Supplier Header Banner
        doc.setFillColor(rgb[0], rgb[1], rgb[2]);
        doc.rect(marginX, cursorY, contentWidth, 9.5, 'F');

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(10);
        doc.setTextColor(255, 255, 255);
        doc.text(
          sanitizePdfText(`Lieferant ${gIdx + 1}: ${group.buyerName}`),
          marginX + 4,
          cursorY + 6.2
        );

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.2);
        doc.text(
          sanitizePdfText(
            `${group.uniquePartsCount} Einzelartikel  |  ${formatQty(group.totalPieces)} Stk gesamt`
          ),
          pageWidth - marginX - 4,
          cursorY + 6.2,
          { align: 'right' }
        );
        cursorY += 10.5;

        if (group.buyerDescription) {
          doc.setFont('helvetica', 'italic');
          doc.setFontSize(7.8);
          doc.setTextColor(...slateMuted);
          doc.text(sanitizePdfText(group.buyerDescription), marginX + 2, cursorY + 3.2);
          cursorY += 5;
        }

        const showLoc = options.includeInstallationLocation;
        const headRow = [
          'Pos.',
          'Kategorie',
          'Art.nr.',
          'Bez. 1',
          'Bez. 2 / Maße',
          'Beschreibung',
          'Gesamt',
        ];
        if (showLoc) headRow.push('Verbaut in');
        headRow.push('Hinweis');

        const catColorsPerRow: ([number, number, number] | null)[] = [];
        const body = group.rows.map((rowSpec) => {
          const it = rowSpec.item;
          const cfgForRow =
            rowSpec.status === 'removed' && baselineBeistell
              ? baselineBeistell
              : ctx.beistellConfig;
          const cat = getCategoryById(cfgForRow, it.categoryId);
          catColorsPerRow.push(cat ? hexToRgb(cat.color) : null);
          const bez1Label = it.isAssembly
            ? `${it.bezeichnung1 || '-'} [Komplett-BG]`
            : it.bezeichnung1 || '-';
          const row = [
            String(rowSpec.posNumber),
            sanitizePdfText(cat ? cat.name : 'Ohne Kategorie'),
            sanitizePdfText(it.bauteilnummer || '-'),
            sanitizePdfText(bez1Label),
            sanitizePdfText(it.bezeichnung2 || ''),
            sanitizePdfText(it.beschreibung || ''),
            formatQty(it.totalAnzahl),
          ];
          if (showLoc) {
            const usageLines = it.usages
              .map(
                (u) =>
                  `Pos ${u.item.objekt} (${formatQty(u.totalAnzahl)} Stk): ${u.parentLabel}`
              )
              .join('\n');
            row.push(sanitizePdfText(usageLines));
          }
          row.push(sanitizePdfText(it.note || ''));
          return row;
        });

        const catColWidth = computeFitColumnWidth(
          doc,
          ['Kategorie', ...body.map((r) => String(r[1]))],
          7.8,
          'bold',
          5.0,
          24,
          options.orientation === 'landscape' ? (showLoc ? 44 : 50) : showLoc ? 32 : 38
        );
        const bnColWidth = computeFitColumnWidth(
          doc,
          ['Art.nr.', ...body.map((r) => String(r[2]))],
          7.8,
          'bold',
          4.2,
          17,
          26
        );
        const qtyColWidth = computeFitColumnWidth(
          doc,
          ['Gesamt', ...body.map((r) => String(r[6]))],
          7.8,
          'bold',
          4.2,
          16,
          24
        );

        const supColumnStyles: UserOptions['columnStyles'] = {
          0: { cellWidth: 13, halign: 'center', cellPadding: { top: 1.9, bottom: 1.9, left: 1.2, right: 1.2 } },
          1: { cellWidth: catColWidth, fontStyle: 'bold' },
          2: { cellWidth: bnColWidth, fontStyle: 'bold' },
          6: { cellWidth: qtyColWidth, halign: 'right', fontStyle: 'bold', textColor: rgb },
        };
        if (showLoc) {
          supColumnStyles[7] = {
            cellWidth: options.orientation === 'landscape' ? 68 : 42,
            fontSize: 7.0,
          };
        }

        const supKey = group.supplierKey;
        const supBaseMap = baselineBom ? (baseLieferBySup.get(supKey) ?? new Map<string, string[]>()) : null;
        const supRowDiffs = computeTableRowsDiff(
          supBaseMap,
          group.rows.map((rowSpec, idx) => ({
            key: rowSpec.item.key,
            cells: body[idx],
            forceRemoved: rowSpec.status === 'removed',
            forceAdded: rowSpec.status === 'added',
          })),
          new Set([0]),
          new Set([2, 6]),
          true
        );
        const supDiffHooks = createDiffTableHooks(supRowDiffs, (data) => {
          if (data.section === 'body' && data.column.index === 1) {
            const cRgb = catColorsPerRow[data.row.index];
            data.cell.styles.textColor = cRgb ?? slateMuted;
          }
        });

        runAutoTable(doc, {
          startY: cursorY,
          margin: { left: marginX, right: marginX, bottom: 14 },
          head: [headRow],
          body,
          theme: 'grid',
          styles: {
            font: 'helvetica',
            fontSize: 7.7,
            cellPadding: 1.9,
            textColor: primaryDark,
            lineColor: borderLight,
            lineWidth: 0.2,
            valign: 'top',
          },
          headStyles: {
            fillColor: [38, 38, 38],
            textColor: [255, 255, 255],
            fontStyle: 'bold',
            fontSize: 7.8,
          },
          alternateRowStyles: {
            fillColor: [248, 250, 250],
          },
          columnStyles: supColumnStyles,
          ...supDiffHooks,
        });

        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        cursorY = ((doc as any).lastAutoTable?.finalY ?? cursorY) + 7;
      });
    }
  }

  // --- SECTION: Aggregated Beistellteile ---
  if (options.includeAggregatedBeistell) {
    if (options.includeLieferabstimmung && cursorY > pageHeight - 55) {
      doc.addPage();
      cursorY = 14;
    }
    const aggSubtitle = options.includeBuyerColumn
      ? `Einkäufer: ${buyerFilterLabel} | Kategorien: ${categoryFilterLabel} | Unterteile kompletter Beistell-Baugruppen sind nicht doppelt gezählt.`
      : `Kategorien: ${categoryFilterLabel} | Alle beigestellten Artikel summiert über alle Baugruppen (ohne Doppelzählung).`;
    drawSectionHeading(
      'Beistellteile - Gesamtübersicht (summiert über alle Baugruppen)',
      aggSubtitle
    );

    if (aggregated.length === 0) {
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(9);
      doc.setTextColor(...slateMuted);
      doc.text('Keine Beistellteile im gewählten Umfang vorhanden.', marginX + 4, cursorY + 3);
      cursorY += 10;
    } else {
      const showLoc = options.includeInstallationLocation;
      const showBuyer = options.includeBuyerColumn;

      const headRow = ['#', 'Art.nr.', 'Bez. 1', 'Bez. 2 / Maße', 'Beschreibung'];
      let nextColIdx = 5;
      const buyerColIdx = showBuyer ? nextColIdx++ : -1;
      if (showBuyer) headRow.push('Einkäufer');
      const catColIdx = nextColIdx++;
      headRow.push('Kategorie');
      const qtyColIdx = nextColIdx++;
      headRow.push('Gesamt');
      const locColIdx = showLoc ? nextColIdx++ : -1;
      if (showLoc) headRow.push('Verbaut in');
      headRow.push('Hinweis');

      const buyerColorsPerRow: ([number, number, number] | null)[] = [];
      const catColorsPerRow: ([number, number, number] | null)[] = [];
      const phantomAggRowIndices = new Set<number>();

      const body = aggregated.map((agg, idx) => {
        if (agg.isPhantom) phantomAggRowIndices.add(idx);
        const buyer = getBuyerById(ctx.beistellConfig, agg.buyerId);
        const cat = getCategoryById(ctx.beistellConfig, agg.categoryId);
        buyerColorsPerRow.push(buyer ? hexToRgb(buyer.color) : null);
        catColorsPerRow.push(cat ? hexToRgb(cat.color) : null);

        const bez1Label = agg.isPhantom
          ? `${agg.bezeichnung1 || '-'} [Phantombaugruppe]`
          : agg.isAssembly
            ? `${agg.bezeichnung1 || '-'} [Komplett-BG]`
            : agg.bezeichnung1 || '-';

        const row = [
          String(idx + 1),
          sanitizePdfText(agg.bauteilnummer || '-'),
          sanitizePdfText(bez1Label),
          sanitizePdfText(agg.bezeichnung2 || ''),
          sanitizePdfText(agg.beschreibung || ''),
        ];
        if (showBuyer) row.push(sanitizePdfText(buyer ? buyer.name : '-'));
        row.push(sanitizePdfText(cat ? cat.name : '-'), formatQty(agg.totalAnzahl));

        if (showLoc) {
          const usageLinesList = agg.usages.map(
            (u) => `Pos ${u.item.objekt} (${formatQty(u.totalAnzahl)} Stk): ${u.parentLabel}`
          );
          if (agg.subsumedUsages.length > 0) {
            const subStr = agg.subsumedUsages
              .map(
                (s) =>
                  `Pos ${s.item.objekt} in BG ${s.coveredByAncestor.objekt} (${formatQty(s.totalAnzahl)} Stk)`
              )
              .join(', ');
            usageLinesList.push(`[Nicht doppelt gezählt - in Beistell-BG: ${subStr}]`);
          }
          row.push(sanitizePdfText(usageLinesList.join('\n')));
        }

        const phantomNoteText =
          agg.isPhantom && agg.phantomChildren.length > 0
            ? formatPhantomContainedPartsText(agg.phantomChildren, true)
            : '';
        const combinedNote = [agg.note, phantomNoteText].filter(Boolean).join('\n');
        row.push(sanitizePdfText(combinedNote));
        return row;
      });

      const bnColWidth = computeFitColumnWidth(
        doc,
        ['Art.nr.', ...body.map((r) => String(r[1]))],
        7.6,
        'bold',
        4.2,
        16,
        26
      );
      const catColWidth = computeFitColumnWidth(
        doc,
        ['Kategorie', ...body.map((r) => String(r[catColIdx]))],
        7.6,
        'bold',
        5.0,
        24,
        options.orientation === 'landscape' ? (showLoc ? 42 : 48) : showLoc ? 30 : 38
      );
      const qtyColWidth = computeFitColumnWidth(
        doc,
        ['Gesamt', ...body.map((r) => String(r[qtyColIdx]))],
        7.6,
        'bold',
        4.2,
        16,
        24
      );
      const columnStyles: UserOptions['columnStyles'] = {
        0: { cellWidth: 13, halign: 'center', cellPadding: { top: 2, bottom: 2, left: 1.2, right: 1.2 } },
        1: { cellWidth: bnColWidth, fontStyle: 'bold' },
        [catColIdx]: { cellWidth: catColWidth, fontStyle: 'bold' },
        [qtyColIdx]: { cellWidth: qtyColWidth, halign: 'right', fontStyle: 'bold', textColor: beistellText },
      };
      if (buyerColIdx >= 0) {
        const buyerColWidth = computeFitColumnWidth(
          doc,
          ['Einkäufer', ...body.map((r) => String(r[buyerColIdx]))],
          7.6,
          'bold',
          5.0,
          26,
          options.orientation === 'landscape' ? (showLoc ? 42 : 50) : showLoc ? 30 : 38
        );
        columnStyles[buyerColIdx] = { cellWidth: buyerColWidth, fontStyle: 'bold' };
      }
      if (locColIdx >= 0) {
        columnStyles[locColIdx] = {
          cellWidth: options.orientation === 'landscape' ? (showBuyer ? 56 : 70) : showBuyer ? 35 : 44,
          fontSize: 7.0,
        };
      }

      // Baseline diff for Aggregated Beistellteile
      let baseAggMap: Map<string, string[]> | null = null;
      if (baselineBom && baselineBeistell) {
        baseAggMap = new Map<string, string[]>();
        const baseAggList = buildAggregatedBeistellteile(
          baselineBom,
          baselineBeistell,
          baselineIncludeDoc,
          effectiveListSort,
          options.selectedBuyerIds,
          options.selectedCategoryIds
        );
        baseAggList.forEach((agg, idx) => {
          const buyer = getBuyerById(baselineBeistell, agg.buyerId);
          const cat = getCategoryById(baselineBeistell, agg.categoryId);
          const bez1Label = agg.isPhantom
            ? `${agg.bezeichnung1 || '-'} [Phantombaugruppe]`
            : agg.isAssembly
              ? `${agg.bezeichnung1 || '-'} [Komplett-BG]`
              : agg.bezeichnung1 || '-';
          const row = [
            String(idx + 1),
            sanitizePdfText(agg.bauteilnummer || '-'),
            sanitizePdfText(bez1Label),
            sanitizePdfText(agg.bezeichnung2 || ''),
            sanitizePdfText(agg.beschreibung || ''),
          ];
          if (showBuyer) row.push(sanitizePdfText(buyer ? buyer.name : '-'));
          row.push(sanitizePdfText(cat ? cat.name : '-'), formatQty(agg.totalAnzahl));
          if (showLoc) {
            const usageLinesList = agg.usages.map(
              (u) => `Pos ${u.item.objekt} (${formatQty(u.totalAnzahl)} Stk): ${u.parentLabel}`
            );
            if (agg.subsumedUsages.length > 0) {
              const subStr = agg.subsumedUsages
                .map(
                  (s) =>
                    `Pos ${s.item.objekt} in BG ${s.coveredByAncestor.objekt} (${formatQty(s.totalAnzahl)} Stk)`
                )
                .join(', ');
              usageLinesList.push(`[Nicht doppelt gezählt - in Beistell-BG: ${subStr}]`);
            }
            row.push(sanitizePdfText(usageLinesList.join('\n')));
          }
          const phantomNoteText =
            agg.isPhantom && agg.phantomChildren.length > 0
              ? formatPhantomContainedPartsText(agg.phantomChildren, true)
              : '';
          row.push(sanitizePdfText([agg.note, phantomNoteText].filter(Boolean).join('\n')));
          baseAggMap!.set(agg.key, row);
        });
      }
      const aggRowDiffs = computeTableRowsDiff(
        baseAggMap,
        aggregated.map((agg, idx) => ({ key: agg.key, cells: body[idx] })),
        new Set([0]),
        new Set([1, qtyColIdx])
      );
      const aggDiffHooks = createDiffTableHooks(aggRowDiffs, (data) => {
        if (data.section === 'body') {
          if (phantomAggRowIndices.has(data.row.index)) {
            data.cell.styles.textColor = phantomText;
            data.cell.styles.fillColor = phantomBg;
            data.cell.styles.fontStyle = 'italic';
          } else if (buyerColIdx >= 0 && data.column.index === buyerColIdx) {
            const rgb = buyerColorsPerRow[data.row.index];
            data.cell.styles.textColor = rgb ?? slateMuted;
          } else if (data.column.index === catColIdx) {
            const rgb = catColorsPerRow[data.row.index];
            data.cell.styles.textColor = rgb ?? slateMuted;
          }
        }
      });

      runAutoTable(doc, {
        startY: cursorY,
        margin: { left: marginX, right: marginX, bottom: 14 },
        head: [headRow],
        body,
        theme: 'grid',
        styles: {
          font: 'helvetica',
          fontSize: 7.6,
          cellPadding: 1.8,
          textColor: primaryDark,
          lineColor: borderLight,
          lineWidth: 0.2,
          valign: 'top',
        },
        headStyles: {
          fillColor: primaryDark,
          textColor: [255, 255, 255],
          fontStyle: 'bold',
          fontSize: 7.8,
        },
        alternateRowStyles: {
          fillColor: beistellSoft,
        },
        columnStyles,
        ...aggDiffHooks,
      });

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      cursorY = ((doc as any).lastAutoTable?.finalY ?? cursorY) + 8;
    }
  }

  // --- SECTION: Beistellteile by Assembly (with configurable summary level & optional location/buyer) ---
  if (options.includeByAssemblyBeistell) {
    if (options.includeAggregatedBeistell && cursorY > pageHeight - 55) {
      doc.addPage();
      cursorY = 14;
    }
    const asmSubtitle = options.includeBuyerColumn
      ? `Einkäufer: ${buyerFilterLabel} | Einbauort: ${options.includeInstallationLocation ? 'Mitgedruckt' : 'Ausgeblendet'}`
      : `Beistellteile je Baugruppe | Einbauort: ${options.includeInstallationLocation ? 'Mitgedruckt' : 'Ausgeblendet'}`;
    drawSectionHeading(`Beistellteile - Nach Baugruppen (${summaryLevelLabel})`, asmSubtitle);

    if (byAssembly.length === 0) {
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(9);
      doc.setTextColor(...slateMuted);
      doc.text('Keine Beistellteile im gewählten Umfang vorhanden.', marginX + 4, cursorY + 3);
      cursorY += 10;
    } else {
      const showLoc = options.includeInstallationLocation;
      const showBuyer = options.includeBuyerColumn;
      const isRolledUp = options.byAssemblySummaryLevel > 0;

      // Baseline map for By-Assembly diffing (assemblyId -> entryRowKey -> cells)
      const baseByAsmMap = new Map<string, Map<string, string[]>>();
      if (baselineBom && baselineBeistell) {
        const baseAsmGroups = buildBeistellteileByAssembly(
          baselineBom,
          baselineBeistell,
          baselineIncludeDoc,
          effectiveListSort,
          options.byAssemblySummaryLevel,
          options.selectedBuyerIds,
          options.selectedCategoryIds
        );
        for (const bg of baseAsmGroups) {
          const m = new Map<string, string[]>();
          bg.entries.forEach((entry, eIdx) => {
            const buyer = getBuyerById(baselineBeistell, entry.buyerId);
            const cat = getCategoryById(baselineBeistell, entry.categoryId);
            const asmSuffix = entry.isPhantom
              ? ' [Phantombaugruppe]'
              : entry.isCompleteAssembly
                ? ' [Komplett-BG]'
                : '';
            const row = [
              isRolledUp ? String(eIdx + 1) : sanitizePdfText(entry.item.objekt),
              sanitizePdfText(entry.item.bauteilnummer || '-'),
              sanitizePdfText(
                `${entry.item.bezeichnung1}${asmSuffix}${entry.item.bezeichnung2 ? ' - ' + entry.item.bezeichnung2 : ''}`
              ),
              sanitizePdfText(entry.item.beschreibung || ''),
            ];
            if (showBuyer) row.push(sanitizePdfText(buyer ? buyer.name : '-'));
            row.push(sanitizePdfText(cat ? cat.name : '-'));
            if (showLoc) row.push(sanitizePdfText(entry.relativePath));
            const phantomNoteText =
              entry.isPhantom && entry.phantomChildren.length > 0
                ? formatPhantomContainedPartsText(entry.phantomChildren, true)
                : '';
            row.push(
              formatQty(entry.anzahlPerAssembly),
              formatQty(entry.totalAnzahl),
              sanitizePdfText([entry.note, phantomNoteText].filter(Boolean).join('\n'))
            );
            m.set(entry.rowKey, row);
          });
          baseByAsmMap.set(bg.assemblyItem.id, m);
        }
      }

      for (const group of byAssembly) {
        if (cursorY > pageHeight - 36) {
          doc.addPage();
          cursorY = 14;
        }
        // Assembly sub-banner
        doc.setFillColor(241, 245, 249);
        doc.setDrawColor(203, 213, 225);
        doc.rect(marginX, cursorY, contentWidth, 7.5, 'FD');

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.7);
        doc.setTextColor(...primaryDark);
        const asmTitle = sanitizePdfText(
          `BG ${group.assemblyItem.objekt} | ${group.assemblyItem.bauteilnummer || '-'} | ${group.assemblyItem.bezeichnung1}${group.assemblyItem.bezeichnung2 ? ` (${group.assemblyItem.bezeichnung2})` : ''}`
        );
        doc.text(asmTitle, marginX + 3, cursorY + 5);

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.9);
        doc.setTextColor(...beistellText);
        doc.text(
          sanitizePdfText(
            `BG-Menge: ${formatQty(group.assemblyItem.totalAnzahl)}x | ${group.entries.length} ${isRolledUp ? 'Artikel' : 'Pos.'} | ${formatQty(group.totalPieces)} Stk Beistellung`
          ),
          pageWidth - marginX - 3,
          cursorY + 5,
          { align: 'right' }
        );
        cursorY += 8.5;

        const headRow = [
          isRolledUp ? '#' : 'Objekt',
          'Art.nr.',
          'Bez. / Maße',
          'Beschreibung',
        ];
        let nextColIdx = 4;
        const buyerColIdx = showBuyer ? nextColIdx++ : -1;
        if (showBuyer) headRow.push('Einkäufer');
        const catColIdx = nextColIdx++;
        headRow.push('Kategorie');
        if (showLoc) {
          nextColIdx++;
          headRow.push('Einbauort');
        }
        const qtyBgIdx = nextColIdx++;
        const qtyTotalIdx = nextColIdx++;
        headRow.push('Anz./BG', 'Gesamt', 'Hinweis');

        const buyerColorsPerRow: ([number, number, number] | null)[] = [];
        const catColorsPerRow: ([number, number, number] | null)[] = [];
        const phantomAsmRowIndices = new Set<number>();

        const body = group.entries.map((entry, eIdx) => {
          if (entry.isPhantom) phantomAsmRowIndices.add(eIdx);
          const buyer = getBuyerById(ctx.beistellConfig, entry.buyerId);
          const cat = getCategoryById(ctx.beistellConfig, entry.categoryId);
          buyerColorsPerRow.push(buyer ? hexToRgb(buyer.color) : null);
          catColorsPerRow.push(cat ? hexToRgb(cat.color) : null);

          const asmSuffix = entry.isPhantom
            ? ' [Phantombaugruppe]'
            : entry.isCompleteAssembly
              ? ' [Komplett-BG]'
              : '';
          const row = [
            isRolledUp ? String(eIdx + 1) : sanitizePdfText(entry.item.objekt),
            sanitizePdfText(entry.item.bauteilnummer || '-'),
            sanitizePdfText(
              `${entry.item.bezeichnung1}${asmSuffix}${entry.item.bezeichnung2 ? ' - ' + entry.item.bezeichnung2 : ''}`
            ),
            sanitizePdfText(entry.item.beschreibung || ''),
          ];
          if (showBuyer) row.push(sanitizePdfText(buyer ? buyer.name : '-'));
          row.push(sanitizePdfText(cat ? cat.name : '-'));
          if (showLoc) row.push(sanitizePdfText(entry.relativePath));
          const phantomNoteText =
            entry.isPhantom && entry.phantomChildren.length > 0
              ? formatPhantomContainedPartsText(entry.phantomChildren, true)
              : '';
          const combinedNote = [entry.note, phantomNoteText].filter(Boolean).join('\n');
          row.push(
            formatQty(entry.anzahlPerAssembly),
            formatQty(entry.totalAnzahl),
            sanitizePdfText(combinedNote)
          );
          return row;
        });

        const bnColWidth = computeFitColumnWidth(
          doc,
          ['Art.nr.', ...body.map((r) => String(r[1]))],
          7.5,
          'bold',
          4.2,
          16,
          26
        );
        const catColWidth = computeFitColumnWidth(
          doc,
          ['Kategorie', ...body.map((r) => String(r[catColIdx]))],
          7.5,
          'bold',
          5.0,
          24,
          options.orientation === 'landscape' ? (showLoc ? 42 : 48) : showLoc ? 30 : 38
        );
        const qtyBgWidth = computeFitColumnWidth(
          doc,
          ['Anz./BG', ...body.map((r) => String(r[qtyBgIdx]))],
          7.5,
          'normal',
          4.2,
          16,
          22
        );
        const qtyTotalWidth = computeFitColumnWidth(
          doc,
          ['Gesamt', ...body.map((r) => String(r[qtyTotalIdx]))],
          7.5,
          'bold',
          4.2,
          16,
          24
        );
        const columnStyles: UserOptions['columnStyles'] = {
          0: isRolledUp
            ? { cellWidth: 13, halign: 'center', fontStyle: 'bold', cellPadding: { top: 1.8, bottom: 1.8, left: 1.2, right: 1.2 } }
            : { cellWidth: 25, fontStyle: 'bold' },
          1: { cellWidth: bnColWidth, fontStyle: 'bold' },
          [catColIdx]: { cellWidth: catColWidth, fontStyle: 'bold' },
          [qtyBgIdx]: { cellWidth: qtyBgWidth, halign: 'right' },
          [qtyTotalIdx]: { cellWidth: qtyTotalWidth, halign: 'right', fontStyle: 'bold', textColor: beistellText },
        };
        if (buyerColIdx >= 0) {
          const buyerColWidth = computeFitColumnWidth(
            doc,
            ['Einkäufer', ...body.map((r) => String(r[buyerColIdx]))],
            7.5,
            'bold',
            5.0,
            26,
            options.orientation === 'landscape' ? (showLoc ? 42 : 50) : showLoc ? 30 : 38
          );
          columnStyles[buyerColIdx] = { cellWidth: buyerColWidth, fontStyle: 'bold' };
        }

        const grpBaseMap = baselineBom
          ? (baseByAsmMap.get(group.assemblyItem.id) ?? new Map<string, string[]>())
          : null;
        const asmRowDiffs = computeTableRowsDiff(
          grpBaseMap,
          group.entries.map((entry, eIdx) => ({ key: entry.rowKey, cells: body[eIdx] })),
          isRolledUp ? new Set([0]) : new Set(),
          new Set([1, qtyBgIdx, qtyTotalIdx])
        );
        const asmDiffHooks = createDiffTableHooks(asmRowDiffs, (data) => {
          if (data.section === 'body') {
            if (phantomAsmRowIndices.has(data.row.index)) {
              data.cell.styles.textColor = phantomText;
              data.cell.styles.fillColor = phantomBg;
              data.cell.styles.fontStyle = 'italic';
            } else if (buyerColIdx >= 0 && data.column.index === buyerColIdx) {
              const rgb = buyerColorsPerRow[data.row.index];
              data.cell.styles.textColor = rgb ?? slateMuted;
            } else if (data.column.index === catColIdx) {
              const rgb = catColorsPerRow[data.row.index];
              data.cell.styles.textColor = rgb ?? slateMuted;
            }
          }
        });

        runAutoTable(doc, {
          startY: cursorY,
          margin: { left: marginX, right: marginX, bottom: 14 },
          head: [headRow],
          body,
          theme: 'grid',
          styles: {
            font: 'helvetica',
            fontSize: 7.5,
            cellPadding: 1.8,
            textColor: primaryDark,
            lineColor: borderLight,
            lineWidth: 0.2,
          },
          headStyles: {
            fillColor: [51, 65, 85],
            textColor: [255, 255, 255],
            fontStyle: 'bold',
            fontSize: 7.5,
          },
          columnStyles,
          ...asmDiffHooks,
        });

        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        cursorY = ((doc as any).lastAutoTable?.finalY ?? cursorY) + 5;
      }
    }
  }

  // --- SECTION: Fasteners (Befestigungsmaterial) ---
  if (options.includeFastenersList) {
    if (
      (options.includeAggregatedBeistell || options.includeByAssemblyBeistell) &&
      cursorY > pageHeight - 55
    ) {
      doc.addPage();
      cursorY = 14;
    }

    drawSectionHeading(
      'Befestigungsmaterial - Gesamtübersicht',
      `Umfang: ${fastenerScopeLabel} | Suchbegriffe: ${ctx.fastenerConfig.keywords.join(', ') || '-'}`
    );

    if (fasteners.length === 0) {
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(9);
      doc.setTextColor(...slateMuted);
      doc.text(
        'Keine Befestigungsteile im gewählten Umfang vorhanden.',
        marginX + 4,
        cursorY + 3
      );
      cursorY += 10;
    } else {
      const tealText: [number, number, number] = [17, 94, 89];
      const showLoc = options.includeInstallationLocation;

      const headRow = [
        'Pos.',
        'Art.nr.',
        'Bez. 1',
        'Bez. 2 / Maße',
        'Beschreibung',
        'Gesamt',
      ];
      if (showLoc) headRow.push('Verbaut in');
      headRow.push('Hinweis');

      const body = fasteners.map((f, idx) => {
        const row = [
          String(idx + 1),
          sanitizePdfText(f.bauteilnummer || '-'),
          sanitizePdfText(f.bezeichnung1 || '-'),
          sanitizePdfText(f.bezeichnung2 || ''),
          sanitizePdfText(f.beschreibung || ''),
          formatQty(f.totalAnzahl),
        ];
        if (showLoc) {
          const usageLines = f.usages
            .map(
              (u) =>
                `Pos ${u.item.objekt} (${formatQty(u.totalAnzahl)} Stk${u.coveredByBeistellBg ? ', in BG ' + u.coveredByBeistellBg.objekt : ''}): ${u.parentLabel}`
            )
            .join('\n');
          row.push(sanitizePdfText(usageLines));
        }
        row.push(sanitizePdfText(f.note || ''));
        return row;
      });

      const fastBnWidth = computeFitColumnWidth(
        doc,
        ['Art.nr.', ...body.map((r) => String(r[1]))],
        7.8,
        'bold',
        4.2,
        16,
        26
      );
      const columnStyles: UserOptions['columnStyles'] = {
        0: { cellWidth: 13, halign: 'center', cellPadding: { top: 2, bottom: 2, left: 1.2, right: 1.2 } },
        1: { cellWidth: fastBnWidth, fontStyle: 'bold' },
        5: { cellWidth: 18, halign: 'right', fontStyle: 'bold', textColor: tealText },
      };
      if (showLoc) {
        columnStyles[6] = {
          cellWidth: options.orientation === 'landscape' ? 66 : 42,
          fontSize: 7.1,
        };
      }

      let baseFastMap: Map<string, string[]> | null = null;
      if (baselineBom && baselineBeistell && baselineFastener) {
        baseFastMap = new Map<string, string[]>();
        const baseFastList = buildAggregatedFasteners(
          baselineBom,
          baselineFastener,
          baselineBeistell,
          baselineIncludeDoc,
          effectiveListSort
        );
        baseFastList.forEach((f, idx) => {
          const row = [
            String(idx + 1),
            sanitizePdfText(f.bauteilnummer || '-'),
            sanitizePdfText(f.bezeichnung1 || '-'),
            sanitizePdfText(f.bezeichnung2 || ''),
            sanitizePdfText(f.beschreibung || ''),
            formatQty(f.totalAnzahl),
          ];
          if (showLoc) {
            const usageLines = f.usages
              .map(
                (u) =>
                  `Pos ${u.item.objekt} (${formatQty(u.totalAnzahl)} Stk${u.coveredByBeistellBg ? ', in BG ' + u.coveredByBeistellBg.objekt : ''}): ${u.parentLabel}`
              )
              .join('\n');
            row.push(sanitizePdfText(usageLines));
          }
          row.push(sanitizePdfText(f.note || ''));
          baseFastMap!.set(f.key, row);
        });
      }
      const fastRowDiffs = computeTableRowsDiff(
        baseFastMap,
        fasteners.map((f, idx) => ({ key: f.key, cells: body[idx] })),
        new Set([0]),
        new Set([1, 5])
      );
      const fastDiffHooks = createDiffTableHooks(fastRowDiffs);

      runAutoTable(doc, {
        startY: cursorY,
        margin: { left: marginX, right: marginX, bottom: 14 },
        head: [headRow],
        body,
        theme: 'grid',
        styles: {
          font: 'helvetica',
          fontSize: 7.8,
          cellPadding: 2,
          textColor: primaryDark,
          lineColor: borderLight,
          lineWidth: 0.2,
          valign: 'top',
        },
        headStyles: {
          fillColor: stagPetrol,
          textColor: [255, 255, 255],
          fontStyle: 'bold',
          fontSize: 8,
        },
        alternateRowStyles: {
          fillColor: stagPetrolSoft,
        },
        columnStyles,
        ...fastDiffHooks,
      });

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      cursorY = ((doc as any).lastAutoTable?.finalY ?? cursorY) + 8;
    }
  }

  // --- SECTION: Full BOM Highlighted ---
  if (options.includeFullBomHighlighted) {
    if (
      options.includeAggregatedBeistell ||
      options.includeByAssemblyBeistell ||
      options.includeFastenersList
    ) {
      doc.addPage();
      cursorY = 14;
    }

    const evalRes = evaluateFilterVisibility(
      ctx.bom,
      ctx.includeDoc,
      options.fullBomRespectCurrentFilters ? ctx.savedFilters : [],
      options.fullBomRespectCurrentFilters ? ctx.quickSearch : '',
      options.fullBomRespectCurrentFilters ? ctx.onlyBeistellteile : false,
      ctx.beistellConfig,
      options.fullBomRespectCurrentFilters ? (ctx.bomBuyerFilter ?? null) : null
    );

    const effectiveExpanded = options.fullBomRespectCurrentDepth
      ? getExpandedIdsForDepth(ctx.bom, ctx.currentDepthSlider)
      : getExpandedIdsForDepth(ctx.bom, ctx.bom.maxDepth);

    const allFlatRows = buildFlattenedTree(
      ctx.bom,
      evalRes.visibleIds,
      evalRes.contextOnlyIds,
      effectiveExpanded,
      'numbering',
      ctx.beistellConfig,
      !options.fullBomRespectCurrentDepth
    );
    const flatRows = options.fullBomHideChildrenOfBeistellBg
      ? allFlatRows.filter((r) => r.coveredByBeistellAncestor === null)
      : allFlatRows;

    drawSectionHeading(
      'Gesamtstückliste (Beistellteile farblich markiert)',
      options.includeBuyerColumn
        ? `Darstellung: ${flatRows.length} Positionen | Farblich markierte Zeilen (grün) sind Beistellteile inkl. Beschaffungszuordnung.${options.fullBomHideChildrenOfBeistellBg ? ' Unterteile kompletter Beistell-BG ausgeblendet.' : ''}`
        : `Darstellung: ${flatRows.length} Positionen | Farblich markierte Zeilen (grün) werden als Beistellteile beigestellt.${options.fullBomHideChildrenOfBeistellBg ? ' Unterteile kompletter Beistell-BG ausgeblendet.' : ''}`
    );

    const beistellRowIndices = new Set<number>();
    const phantomBomRowIndices = new Set<number>();
    const coveredByBgRowIndices = new Set<number>();
    const hasChildBeistellIndices = new Set<number>();

    const body = flatRows.map((row, idx) => {
      const isB = row.isBeistellteil;
      const isPhantomRow =
        isB && row.hasVisibleChildren && isItemPhantomAssembly(row.item, ctx.beistellConfig);
      if (isPhantomRow) phantomBomRowIndices.add(idx);
      else if (isB) beistellRowIndices.add(idx);
      else if (row.coveredByBeistellAncestor) coveredByBgRowIndices.add(idx);
      else if (row.hasBeistellteilDescendant) hasChildBeistellIndices.add(idx);

      const buyer =
        isB && options.includeBuyerColumn
          ? getBuyerById(ctx.beistellConfig, getItemBuyerId(row.item, ctx.beistellConfig))
          : null;

      const indent = row.item.depth > 1 ? '  '.repeat(row.item.depth - 1) + '|- ' : '';
      const baseTag = isPhantomRow
        ? 'PHANTOM-BG'
        : row.hasVisibleChildren
          ? 'BEISTELL-BG'
          : 'BEISTELLTEIL';
      const isRemovedRow = row.item.removalStatus === 'strikethrough';
      const statusLabel = isRemovedRow
        ? 'ENTFERNT'
        : isB
          ? buyer
            ? `${baseTag}\n(${buyer.name})`
            : baseTag
          : row.coveredByBeistellAncestor
            ? `in BG ${row.coveredByBeistellAncestor.objekt}`
            : row.hasBeistellteilDescendant
              ? 'enthält BT'
              : '';
      const baseNote = getBeistellteilNote(row.item, ctx.beistellConfig);
      const phantomNote = isPhantomRow
        ? formatPhantomContainedPartsText(
            getPhantomContainedParts([row.item], ctx.bom, ctx.beistellConfig, ctx.includeDoc),
            true
          )
        : '';
      const combinedNote = [baseNote, phantomNote].filter(Boolean).join('\n');
      return [
        sanitizePdfText(`${indent}${row.item.objekt}`),
        sanitizePdfText(row.item.bauteilnummer || '-'),
        formatQty(row.item.anzahl),
        formatQty(row.item.totalAnzahl),
        sanitizePdfText(row.item.bezeichnung1 || ''),
        sanitizePdfText(row.item.bezeichnung2 || ''),
        sanitizePdfText(row.item.beschreibung || ''),
        sanitizePdfText(statusLabel),
        sanitizePdfText(combinedNote),
      ];
    });

    const bomBnWidth = computeFitColumnWidth(
      doc,
      ['Art.nr.', ...body.map((r) => String(r[1]))],
      7.2,
      'bold',
      4.0,
      16,
      25
    );

    // Baseline map for Full BOM diffing (itemId -> cells)
    let baseBomMap: Map<string, string[]> | null = null;
    if (baselineBom && baselineBeistell) {
      baseBomMap = new Map<string, string[]>();
      const baseEval = evaluateFilterVisibility(
        baselineBom,
        baselineIncludeDoc,
        options.fullBomRespectCurrentFilters ? ctx.savedFilters : [],
        options.fullBomRespectCurrentFilters ? ctx.quickSearch : '',
        options.fullBomRespectCurrentFilters ? ctx.onlyBeistellteile : false,
        baselineBeistell,
        options.fullBomRespectCurrentFilters ? (ctx.bomBuyerFilter ?? null) : null
      );
      const baseExp = options.fullBomRespectCurrentDepth
        ? getExpandedIdsForDepth(baselineBom, ctx.currentDepthSlider)
        : getExpandedIdsForDepth(baselineBom, baselineBom.maxDepth);
      const baseAllFlat = buildFlattenedTree(
        baselineBom,
        baseEval.visibleIds,
        baseEval.contextOnlyIds,
        baseExp,
        'numbering',
        baselineBeistell,
        !options.fullBomRespectCurrentDepth
      );
      const baseFlat = options.fullBomHideChildrenOfBeistellBg
        ? baseAllFlat.filter((r) => r.coveredByBeistellAncestor === null)
        : baseAllFlat;
      for (const row of baseFlat) {
        const isB = row.isBeistellteil;
        const isPhantomRow =
          isB && row.hasVisibleChildren && isItemPhantomAssembly(row.item, baselineBeistell);
        const buyer =
          isB && options.includeBuyerColumn
            ? getBuyerById(baselineBeistell, getItemBuyerId(row.item, baselineBeistell))
            : null;
        const indent = row.item.depth > 1 ? '  '.repeat(row.item.depth - 1) + '|- ' : '';
        const baseTag = isPhantomRow
          ? 'PHANTOM-BG'
          : row.hasVisibleChildren
            ? 'BEISTELL-BG'
            : 'BEISTELLTEIL';
        const statusLabel = isB
          ? buyer
            ? `${baseTag}\n(${buyer.name})`
            : baseTag
          : row.coveredByBeistellAncestor
            ? `in BG ${row.coveredByBeistellAncestor.objekt}`
            : row.hasBeistellteilDescendant
              ? 'enthält BT'
              : '';
        const baseNote = getBeistellteilNote(row.item, baselineBeistell);
        const phantomNote = isPhantomRow
          ? formatPhantomContainedPartsText(
              getPhantomContainedParts([row.item], baselineBom, baselineBeistell, baselineIncludeDoc),
              true
            )
          : '';
        baseBomMap.set(row.item.id, [
          sanitizePdfText(`${indent}${row.item.objekt}`),
          sanitizePdfText(row.item.bauteilnummer || '-'),
          formatQty(row.item.anzahl),
          formatQty(row.item.totalAnzahl),
          sanitizePdfText(row.item.bezeichnung1 || ''),
          sanitizePdfText(row.item.bezeichnung2 || ''),
          sanitizePdfText(row.item.beschreibung || ''),
          sanitizePdfText(statusLabel),
          sanitizePdfText([baseNote, phantomNote].filter(Boolean).join('\n')),
        ]);
      }
    }
    const bomRowDiffs = computeTableRowsDiff(
      baseBomMap,
      flatRows.map((row, idx) => ({
        key: row.item.id,
        cells: body[idx],
        forceRemoved: row.item.removalStatus === 'strikethrough',
      })),
      new Set(),
      new Set([0, 1, 2, 3]),
      true
    );
    const bomDiffHooks = createDiffTableHooks(bomRowDiffs, (data) => {
      if (data.section === 'body') {
        if (phantomBomRowIndices.has(data.row.index)) {
          data.cell.styles.fillColor = phantomBg;
          data.cell.styles.textColor = phantomText;
          data.cell.styles.fontStyle = 'italic';
        } else if (beistellRowIndices.has(data.row.index)) {
          data.cell.styles.fillColor = beistellBg;
          data.cell.styles.textColor = beistellDark;
          if (data.column.index === 0 || data.column.index === 1 || data.column.index === 7) {
            data.cell.styles.fontStyle = 'bold';
          }
        } else if (coveredByBgRowIndices.has(data.row.index)) {
          data.cell.styles.fillColor = beistellSoft;
          data.cell.styles.textColor = [100, 116, 139];
          if (data.column.index === 7) {
            data.cell.styles.fontStyle = 'italic';
            data.cell.styles.textColor = beistellText;
          }
        } else if (hasChildBeistellIndices.has(data.row.index) && data.column.index === 7) {
          data.cell.styles.textColor = beistellBorder;
          data.cell.styles.fontStyle = 'italic';
        }
      }
    });

    runAutoTable(doc, {
      startY: cursorY,
      margin: { left: marginX, right: marginX, bottom: 14 },
      head: [
        [
          'Objekt',
          'Art.nr.',
          'Anz.',
          'Ges.',
          'Bez. 1',
          'Bez. 2 / Maße',
          'Beschreibung',
          options.includeBuyerColumn ? 'Status / Einkäufer' : 'Status',
          'Hinweis',
        ],
      ],
      body,
      theme: 'grid',
      styles: {
        font: 'helvetica',
        fontSize: 7.1,
        cellPadding: 1.4,
        textColor: primaryDark,
        lineColor: borderLight,
        lineWidth: 0.15,
      },
      headStyles: {
        fillColor: primaryDark,
        textColor: [255, 255, 255],
        fontStyle: 'bold',
        fontSize: 7.3,
      },
      columnStyles: {
        0: { cellWidth: options.orientation === 'landscape' ? 38 : 28 },
        1: { cellWidth: bomBnWidth },
        2: { cellWidth: 12, halign: 'right' },
        3: { cellWidth: 13, halign: 'right' },
        7: { cellWidth: options.includeBuyerColumn ? 27 : 22, halign: 'center' },
      },
      ...bomDiffHooks,
    });
  }

  // --- Add Footers & Page Numbers to every page ---
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setDrawColor(...borderLight);
    doc.setLineWidth(0.25);
    doc.line(marginX, pageHeight - 10, pageWidth - marginX, pageHeight - 10);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(...slateMuted);
    doc.text(
      sanitizePdfText(
        `${options.projectTitle || ctx.bom.fileName}${revDisplay ? '  |  ' + revDisplay : ''}${options.supplierName ? '  |  Lieferant: ' + options.supplierName : ''}`
      ),
      marginX,
      pageHeight - 5.8
    );
    doc.text(`Seite ${p} von ${totalPages}`, pageWidth - marginX, pageHeight - 5.8, {
      align: 'right',
    });
  }

  const outFileName = buildExportFileName(
    options.projectTitle,
    ctx.bom.fileName,
    options,
    revState,
    'pdf'
  );
  doc.save(outFileName);
}
