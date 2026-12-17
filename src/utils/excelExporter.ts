import ExcelJS from 'exceljs';
import { STAG_LOGO_DATA_URL } from '../assets/stagLogoData';
import type {
  AggregatedBeistellteil,
  AggregatedFastener,
  AssemblyBeistellGroup,
  LieferabstimmungSupplierGroup,
  PdfExportOptions,
  RowDiffInfo,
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
  getBeistellteilNote,
  getBuyerById,
  getCategoryById,
  getExpandedIdsForDepth,
  getItemBuyerId,
  getItemCategoryId,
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
import type { PdfExportContext } from './pdfExporter';

// --- STAG Corporate Identity ARGB Palette ---
const COLOR = {
  petrol: 'FF00918E',
  petrolDark: 'FF006E6C',
  petrolSoft: 'FFE6F5F4',
  anthrazit: 'FF181716',
  charcoal: 'FF262626',
  slate: 'FF475569',
  muted: 'FF666B6B',
  white: 'FFFFFFFF',
  border: 'FFD6DCDC',
  borderDark: 'FF99B8B7',
  zebraLight: 'FFF8FAFA',
  zebraBeistell: 'FFF4FDF7',
  level1Bg: 'FFF1F5F5',
  beistellFill: 'FFDCFCE7',
  beistellSoft: 'FFF0FDF4',
  beistellText: 'FF15803D',
  beistellDark: 'FF14532D',
  beistellTab: 'FF16A34A',
  phantomText: 'FF6B7280',
  phantomBg: 'FFF3F4F6',
  sumBg: 'FFE6F5F4',
  revYellow: 'FFFFF59D',
  revRed: 'FFDC2626',
};

function applyExcelCellDiff(
  cell: ExcelJS.Cell,
  rawVal: string | number,
  rowDiff: RowDiffInfo | undefined,
  colIdx: number,
  baseFont: Partial<ExcelJS.Font>
): void {
  if (!rowDiff || !rowDiff.rowChanged) return;
  cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLOR.revYellow } };

  if (rowDiff.strikethrough) {
    cell.font = {
      ...baseFont,
      bold: true,
      strike: true,
      color: { argb: COLOR.revRed },
    };
    return;
  }

  const cDiff = rowDiff.cells[colIdx];
  if (!cDiff || !cDiff.changed) return;

  if (typeof rawVal === 'number' || cDiff.allChanged) {
    cell.font = {
      ...baseFont,
      bold: true,
      color: { argb: COLOR.revRed },
    };
    return;
  }

  // Mixed unchanged + changed text parts -> native Excel RichText!
  cell.value = {
    richText: cDiff.segments.map((seg) => ({
      text: seg.text,
      font: seg.changed
        ? { name: 'Calibri', size: baseFont.size ?? 10, bold: true, color: { argb: COLOR.revRed } }
        : { ...baseFont },
    })),
  };
}

const THIN_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: COLOR.border } },
  bottom: { style: 'thin', color: { argb: COLOR.border } },
  left: { style: 'thin', color: { argb: COLOR.border } },
  right: { style: 'thin', color: { argb: COLOR.border } },
};

const HEADER_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: COLOR.anthrazit } },
  bottom: { style: 'medium', color: { argb: COLOR.petrol } },
  left: { style: 'thin', color: { argb: 'FF3A3A3A' } },
  right: { style: 'thin', color: { argb: 'FF3A3A3A' } },
};

const SUM_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: COLOR.anthrazit } },
  bottom: { style: 'double', color: { argb: COLOR.anthrazit } },
  left: { style: 'thin', color: { argb: COLOR.border } },
  right: { style: 'thin', color: { argb: COLOR.border } },
};

function hexToArgb(hex: string | null | undefined, fallback = COLOR.anthrazit): string {
  if (!hex) return fallback;
  const clean = hex.replace('#', '').trim();
  if (clean.length === 6 && /^[0-9a-fA-F]{6}$/.test(clean)) {
    return `FF${clean.toUpperCase()}`;
  }
  return fallback;
}

function makeUniqueSheetName(raw: string, used: Set<string>): string {
  const cleaned = raw
    .replace(/[\[\]:*?/\\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const base = (cleaned || 'Blatt').slice(0, 31);
  if (!used.has(base.toLowerCase())) {
    used.add(base.toLowerCase());
    return base;
  }
  for (let i = 2; i < 99; i++) {
    const suffix = `_${i}`;
    const candidate = `${base.slice(0, 31 - suffix.length)}${suffix}`;
    if (!used.has(candidate.toLowerCase())) {
      used.add(candidate.toLowerCase());
      return candidate;
    }
  }
  return `Blatt_${used.size + 1}`;
}

function colLetter(colIdx1Based: number): string {
  let n = colIdx1Based;
  let s = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    s = String.fromCharCode(65 + rem) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

function qtyNumFmt(val: number): string {
  return Number.isInteger(val) ? '#,##0' : '#,##0.###';
}

interface DataColumnSpec {
  header: string;
  minWidth?: number;
  maxWidth?: number;
  align?: 'left' | 'center' | 'right';
  isNumeric?: boolean;
  wrap?: boolean;
  bold?: boolean;
}

/**
 * Configures title banner, styled table header, frozen pane, print setup, and auto-sized columns.
 */
function initStyledDataSheet(
  wb: ExcelJS.Workbook,
  sheetName: string,
  tabColorArgb: string,
  title: string,
  subtitle: string,
  columns: DataColumnSpec[],
  orientation: 'landscape' | 'portrait',
  headerFillArgb = COLOR.anthrazit
): { ws: ExcelJS.Worksheet; headerRowNumber: number } {
  const ws = wb.addWorksheet(sheetName, {
    properties: {
      tabColor: { argb: tabColorArgb },
    },
    pageSetup: {
      paperSize: 9, // A4
      orientation,
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      margins: {
        left: 0.4,
        right: 0.4,
        top: 0.5,
        bottom: 0.55,
        header: 0.25,
        footer: 0.25,
      },
    },
  });

  const colCount = columns.length;
  const lastCol = colLetter(colCount);

  // Row 1: Title Banner
  ws.mergeCells(`A1:${lastCol}1`);
  const titleRow = ws.getRow(1);
  titleRow.height = 24;
  const titleCell = ws.getCell('A1');
  titleCell.value = title;
  titleCell.font = { name: 'Calibri', size: 13, bold: true, color: { argb: COLOR.anthrazit } };
  titleCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLOR.petrolSoft } };
  titleCell.border = {
    bottom: { style: 'medium', color: { argb: COLOR.petrol } },
  };

  // Row 2: Subtitle / Context line
  ws.mergeCells(`A2:${lastCol}2`);
  const subRow = ws.getRow(2);
  subRow.height = 17;
  const subCell = ws.getCell('A2');
  subCell.value = subtitle;
  subCell.font = { name: 'Calibri', size: 9.5, italic: true, color: { argb: COLOR.muted } };
  subCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };

  // Row 3: Thin spacer
  ws.getRow(3).height = 6;

  // Row 4: Styled Table Header
  const headerRowNumber = 4;
  const headerRow = ws.getRow(headerRowNumber);
  headerRow.height = 26;
  columns.forEach((col, i) => {
    const cell = headerRow.getCell(i + 1);
    cell.value = col.header;
    cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: COLOR.white } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: headerFillArgb } };
    cell.alignment = {
      vertical: 'middle',
      horizontal: col.align ?? (col.isNumeric ? 'right' : 'left'),
      wrapText: true,
    };
    cell.border = HEADER_BORDER;
  });

  // Freeze title + table header rows
  ws.views = [{ state: 'frozen', ySplit: headerRowNumber, showGridLines: true }];

  // Repeat header on every printed page + page number footer
  ws.pageSetup.printTitlesRow = `1:${headerRowNumber}`;
  ws.headerFooter = {
    oddFooter: `&L${title}&RSeite &P von &N`,
  };

  return { ws, headerRowNumber };
}

/**
 * Computes comfortable column widths, applies AutoFilter, and appends an optional SUBTOTAL(109) row.
 */
function finalizeStyledDataSheet(
  ws: ExcelJS.Worksheet,
  headerRowNumber: number,
  lastDataRowNumber: number,
  columns: DataColumnSpec[],
  sumSpecs?: { colIdx1Based: number; cachedSum: number; labelColIdx1Based?: number }[]
): void {
  const colCount = columns.length;
  const hasData = lastDataRowNumber >= headerRowNumber + 1;

  // Apply AutoFilter ONLY over header + data rows (excludes SUMME row so sorting/filtering works cleanly!)
  if (hasData && colCount > 0) {
    ws.autoFilter = {
      from: { row: headerRowNumber, column: 1 },
      to: { row: lastDataRowNumber, column: colCount },
    };
  }

  // Optional SUBTOTAL(109, ...) summary row (recalculates dynamically when AutoFilter is applied!)
  if (hasData && sumSpecs && sumSpecs.length > 0) {
    const sumRowNum = lastDataRowNumber + 1;
    const sumRow = ws.getRow(sumRowNum);
    sumRow.height = 22;

    for (let c = 1; c <= colCount; c++) {
      const cell = sumRow.getCell(c);
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLOR.sumBg } };
      cell.border = SUM_BORDER;
      cell.font = { name: 'Calibri', size: 10.5, bold: true, color: { argb: COLOR.anthrazit } };
      cell.alignment = { vertical: 'middle' };
    }

    const firstLabelCol = sumSpecs[0].labelColIdx1Based ?? Math.max(1, sumSpecs[0].colIdx1Based - 1);
    const labelCell = sumRow.getCell(firstLabelCol);
    labelCell.value = 'SUMME (sichtbare Zeilen)';
    labelCell.alignment = { vertical: 'middle', horizontal: 'right' };

    for (const spec of sumSpecs) {
      const letter = colLetter(spec.colIdx1Based);
      const cell = sumRow.getCell(spec.colIdx1Based);
      cell.value = {
        formula: `SUBTOTAL(109,${letter}${headerRowNumber + 1}:${letter}${lastDataRowNumber})`,
        result: roundQty(spec.cachedSum),
      };
      cell.numFmt = qtyNumFmt(spec.cachedSum);
      cell.alignment = { vertical: 'middle', horizontal: 'right' };
      cell.font = { name: 'Calibri', size: 10.5, bold: true, color: { argb: COLOR.petrolDark } };
    }
  }

  // Auto-size columns from actual header + cell contents
  columns.forEach((spec, idx) => {
    const c = idx + 1;
    let widest = spec.header.length + 3;

    const maxScanRow = Math.min(ws.rowCount, headerRowNumber + 600);
    for (let r = headerRowNumber + 1; r <= maxScanRow; r++) {
      const val = ws.getRow(r).getCell(c).value;
      if (val === null || val === undefined) continue;
      let str = '';
      if (typeof val === 'object' && 'richText' in val && Array.isArray(val.richText)) {
        str = val.richText.map((rt) => rt.text).join('');
      } else if (typeof val === 'object' && 'result' in val && val.result !== undefined) {
        str = String(val.result);
      } else if (typeof val === 'number') {
        str = val.toLocaleString('de-DE');
      } else {
        str = String(val);
      }
      for (const line of str.split('\n')) {
        if (line.length > widest) widest = line.length;
      }
    }

    const minW = spec.minWidth ?? 9;
    const maxW = spec.maxWidth ?? 48;
    ws.getColumn(c).width = Math.min(maxW, Math.max(minW, Math.ceil(widest + 3.5)));
  });
}

function estimateRowHeight(values: (string | number | null | undefined)[], colWidths: number[]): number {
  let maxLines = 1;
  values.forEach((v, idx) => {
    if (v === null || v === undefined) return;
    const text = String(v);
    const width = Math.max(12, colWidths[idx] ?? 24);
    const explicitLines = text.split('\n');
    let lines = 0;
    for (const l of explicitLines) {
      lines += Math.max(1, Math.ceil(l.length / width));
    }
    if (lines > maxLines) maxLines = lines;
  });
  return Math.min(130, Math.max(19, maxLines * 14.5 + 5));
}

export async function buildSupplierExcelWorkbook(
  options: PdfExportOptions,
  ctx: PdfExportContext
): Promise<{ fileName: string; buffer: ArrayBuffer; sheetNames: string[] }> {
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

  const wb = new ExcelJS.Workbook();
  wb.creator = options.authorName || 'STAG Stücklisten-Manager';
  wb.created = new Date();
  wb.modified = new Date();
  wb.calcProperties.fullCalcOnLoad = true;

  const usedNames = new Set<string>();
  const createdSheetsMeta: { name: string; desc: string }[] = [];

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

  const projectLabel = options.projectTitle || ctx.bom.fileName;

  // Pre-reserve Overview sheet at position 0 if requested (we populate sheet index at the end!)
  let wsOverview: ExcelJS.Worksheet | null = null;
  if (options.includeSummaryHeader) {
    wsOverview = wb.addWorksheet(makeUniqueSheetName('Übersicht', usedNames), {
      properties: { tabColor: { argb: COLOR.petrol } },
      pageSetup: {
        paperSize: 9,
        orientation: options.orientation,
        fitToPage: true,
        fitToWidth: 1,
        fitToHeight: 1,
      },
    });
  }

  // --- SHEET(S): Lieferabstimmung (Gesamt + 1 Blatt pro Lieferant) ---
  if (options.includeLieferabstimmung) {
    const showLoc = options.includeInstallationLocation;
    const combinedCols: DataColumnSpec[] = [
      { header: 'Einkäufer', minWidth: 20, maxWidth: 30, bold: true },
      { header: 'Pos.', minWidth: 6, maxWidth: 9, align: 'center', isNumeric: true },
      { header: 'Kategorie', minWidth: 18, maxWidth: 28, bold: true },
      { header: 'Art.nr.', minWidth: 11, maxWidth: 18, bold: true },
      { header: 'Bez. 1', minWidth: 22, maxWidth: 36, wrap: true },
      { header: 'Bez. 2 / Maße', minWidth: 18, maxWidth: 32, wrap: true },
      { header: 'Beschreibung', minWidth: 20, maxWidth: 34, wrap: true },
      { header: 'Gesamt', minWidth: 11, maxWidth: 16, align: 'right', isNumeric: true, bold: true },
    ];
    if (showLoc) {
      combinedCols.push({ header: 'Verbaut in', minWidth: 32, maxWidth: 52, wrap: true });
    }
    combinedCols.push(
      { header: 'Hinweis', minWidth: 18, maxWidth: 32, wrap: true },
      { header: 'Rückmeldung / Liefertermin', minWidth: 22, maxWidth: 30, wrap: true }
    );

    const sheetNameComb = makeUniqueSheetName('Lieferabstimmung_Gesamt', usedNames);
    const { ws: wsComb, headerRowNumber: hdrComb } = initStyledDataSheet(
      wb,
      sheetNameComb,
      COLOR.anthrazit,
      'LIEFERABSTIMMUNG – GESAMTÜBERSICHT NACH LIEFERANTEN',
      `Projekt: ${projectLabel} | Stand: ${options.dateStr} | Einkäufer: ${buyerFilterLabel} | Kategorien: ${categoryFilterLabel}`,
      combinedCols,
      options.orientation,
      COLOR.anthrazit
    );

    // Precompute baseline groups & revision-aware stable-numbered Lieferabstimmung
    const baseLieferGroupsForExcel =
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
      baseLieferGroupsForExcel,
      revState
    );

    const baseLieferCombinedMap = new Map<string, string[]>();
    const baseLieferBySupMap = new Map<string, Map<string, string[]>>();
    if (baseLieferGroupsForExcel && baselineBeistell) {
      for (const bg of baseLieferGroupsForExcel) {
        const supKey = bg.buyerId ?? UNASSIGNED_BUYER_ID;
        const perSup = new Map<string, string[]>();
        bg.items.forEach((it, idx) => {
          const cat = getCategoryById(baselineBeistell, it.categoryId);
          const bez1Label = it.isAssembly
            ? `${it.bezeichnung1 || '-'} [Komplett-BG]`
            : it.bezeichnung1 || '-';
          const locStr = showLoc
            ? it.usages
              .map((u) => `Pos ${u.item.objekt} (${u.totalAnzahl} Stk): ${u.parentLabel}`)
              .join('\n')
            : null;
          const combCells = [
            bg.buyerName,
            String(idx + 1),
            cat ? cat.name : 'Ohne Kategorie',
            it.bauteilnummer || '-',
            bez1Label,
            it.bezeichnung2 || '',
            it.beschreibung || '',
            String(it.totalAnzahl),
          ];
          if (showLoc) combCells.push(locStr ?? '');
          combCells.push(it.note || '', '');
          baseLieferCombinedMap.set(`${supKey}::${it.key}`, combCells);

          const supCells = [
            String(idx + 1),
            cat ? cat.name : 'Ohne Kategorie',
            it.bauteilnummer || '-',
            bez1Label,
            it.bezeichnung2 || '',
            it.beschreibung || '',
            String(it.totalAnzahl),
          ];
          if (showLoc) supCells.push(locStr ?? '');
          supCells.push(it.note || '', '');
          perSup.set(it.key, supCells);
        });
        baseLieferBySupMap.set(supKey, perSup);
      }
    }

    let rIdx = hdrComb;
    let sumCombined = 0;
    const estWidthsComb = combinedCols.map((c) => c.maxWidth ?? 26);

    const combEntries: {
      key: string;
      values: (string | number)[];
      buyerArgb: string;
      catArgb: string;
      status: 'unchanged' | 'added' | 'modified' | 'removed';
    }[] = [];

    for (const group of revLieferGroups) {
      const supKey = group.supplierKey;
      const buyerArgb = hexToArgb(group.buyerColor, COLOR.anthrazit);
      for (const rowSpec of group.rows) {
        const it = rowSpec.item;
        const isRemoved = rowSpec.status === 'removed';
        const cfgForRow =
          isRemoved && baselineBeistell ? baselineBeistell : ctx.beistellConfig;
        const cat = getCategoryById(cfgForRow, it.categoryId);
        const catArgb = hexToArgb(cat?.color, COLOR.muted);
        const bez1Label = it.isAssembly
          ? `${it.bezeichnung1 || '-'} [Komplett-BG]`
          : it.bezeichnung1 || '-';

        // Removed rows store quantity as text so Excel SUBTOTAL(9, ...) does not count them!
        const qtyCellVal: string | number = isRemoved ? String(it.totalAnzahl) : it.totalAnzahl;

        const values: (string | number)[] = [
          group.buyerName,
          rowSpec.posNumber,
          cat ? cat.name : 'Ohne Kategorie',
          it.bauteilnummer || '-',
          bez1Label,
          it.bezeichnung2 || '',
          it.beschreibung || '',
          qtyCellVal,
        ];
        if (showLoc) {
          values.push(
            it.usages
              .map((u) => `Pos ${u.item.objekt} (${u.totalAnzahl} Stk): ${u.parentLabel}`)
              .join('\n')
          );
        }
        values.push(it.note || '', '');
        if (!isRemoved) {
          sumCombined = roundQty(sumCombined + it.totalAnzahl);
        }
        combEntries.push({
          key: `${supKey}::${it.key}`,
          values,
          buyerArgb,
          catArgb,
          status: rowSpec.status,
        });
      }
    }

    const combRowDiffs = computeTableRowsDiff(
      baselineBom ? baseLieferCombinedMap : null,
      combEntries.map((e) => ({
        key: e.key,
        cells: e.values.map(String),
        forceRemoved: e.status === 'removed',
        forceAdded: e.status === 'added',
      })),
      new Set([1, combinedCols.length - 1]),
      new Set([3, 7]),
      true
    );

    combEntries.forEach((entry, eIdx) => {
      rIdx++;
      const row = wsComb.getRow(rIdx);
      row.height = estimateRowHeight(entry.values, estWidthsComb);
      const zebraBg = rIdx % 2 === 1 ? COLOR.zebraLight : COLOR.white;
      const rDiff = combRowDiffs[eIdx];

      entry.values.forEach((v, cIdx) => {
        const cell = row.getCell(cIdx + 1);
        const colSpec = combinedCols[cIdx];
        cell.value = v;
        cell.border = THIN_BORDER;
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: zebraBg } };
        cell.alignment = {
          vertical: 'top',
          horizontal: colSpec.align ?? (colSpec.isNumeric ? 'right' : 'left'),
          wrapText: Boolean(colSpec.wrap),
        };
        const baseFont: Partial<ExcelJS.Font> = {
          name: 'Calibri',
          size: 10,
          bold: Boolean(colSpec.bold),
          color: {
            argb:
              cIdx === 0
                ? entry.buyerArgb
                : cIdx === 2
                  ? entry.catArgb
                  : cIdx === 7
                    ? COLOR.petrolDark
                    : COLOR.anthrazit,
          },
        };
        cell.font = baseFont;
        if (colSpec.isNumeric && typeof v === 'number') {
          cell.numFmt = cIdx === 1 ? '0' : qtyNumFmt(v);
        }
        applyExcelCellDiff(cell, v, rDiff, cIdx, baseFont);
      });
    });

    finalizeStyledDataSheet(wsComb, hdrComb, rIdx, combinedCols, [
      { colIdx1Based: 8, cachedSum: sumCombined, labelColIdx1Based: 7 },
    ]);
    createdSheetsMeta.push({
      name: sheetNameComb,
      desc: `Alle Positionen der Lieferabstimmung (${revLieferGroups.length} Lieferanten)`,
    });

    // Separate color-tabbed sheet per supplier (stable Pos. numbers, bottom-append, 2-stage strikethrough!)
    revLieferGroups.forEach((group, gIdx) => {
      const buyerArgb = hexToArgb(group.buyerColor, COLOR.petrol);
      const supCols: DataColumnSpec[] = [
        { header: 'Pos.', minWidth: 6, maxWidth: 9, align: 'center', isNumeric: true },
        { header: 'Kategorie', minWidth: 18, maxWidth: 28, bold: true },
        { header: 'Art.nr.', minWidth: 11, maxWidth: 18, bold: true },
        { header: 'Bez. 1', minWidth: 22, maxWidth: 36, wrap: true },
        { header: 'Bez. 2 / Maße', minWidth: 18, maxWidth: 32, wrap: true },
        { header: 'Beschreibung', minWidth: 20, maxWidth: 34, wrap: true },
        { header: 'Gesamt', minWidth: 11, maxWidth: 16, align: 'right', isNumeric: true, bold: true },
      ];
      if (showLoc) {
        supCols.push({ header: 'Verbaut in', minWidth: 32, maxWidth: 52, wrap: true });
      }
      supCols.push(
        { header: 'Hinweis', minWidth: 18, maxWidth: 32, wrap: true },
        { header: 'Rückmeldung / Liefertermin', minWidth: 22, maxWidth: 30, wrap: true }
      );

      const supSheetName = makeUniqueSheetName(`L${gIdx + 1}_${group.buyerName}`, usedNames);
      const { ws: wsSup, headerRowNumber: hdrSup } = initStyledDataSheet(
        wb,
        supSheetName,
        buyerArgb,
        `LIEFERANT ${gIdx + 1}: ${group.buyerName.toUpperCase()}`,
        `Projekt: ${projectLabel} | ${group.uniquePartsCount} Artikel · ${group.totalPieces} Stk gesamt${group.buyerDescription ? ` | ${group.buyerDescription}` : ''}`,
        supCols,
        options.orientation,
        buyerArgb
      );

      let sr = hdrSup;
      let sumSup = 0;
      const estWidthsSup = supCols.map((c) => c.maxWidth ?? 26);

      const supRowsData = group.rows.map((rowSpec) => {
        const it = rowSpec.item;
        const isRemoved = rowSpec.status === 'removed';
        const cfgForRow =
          isRemoved && baselineBeistell ? baselineBeistell : ctx.beistellConfig;
        const cat = getCategoryById(cfgForRow, it.categoryId);
        const catArgb = hexToArgb(cat?.color, COLOR.muted);
        const bez1Label = it.isAssembly
          ? `${it.bezeichnung1 || '-'} [Komplett-BG]`
          : it.bezeichnung1 || '-';

        // Removed rows store quantity as text so Excel SUBTOTAL(9, ...) does not count them!
        const qtyCellVal: string | number = isRemoved ? String(it.totalAnzahl) : it.totalAnzahl;

        const values: (string | number)[] = [
          rowSpec.posNumber,
          cat ? cat.name : 'Ohne Kategorie',
          it.bauteilnummer || '-',
          bez1Label,
          it.bezeichnung2 || '',
          it.beschreibung || '',
          qtyCellVal,
        ];
        if (showLoc) {
          values.push(
            it.usages
              .map((u) => `Pos ${u.item.objekt} (${u.totalAnzahl} Stk): ${u.parentLabel}`)
              .join('\n')
          );
        }
        values.push(it.note || '', '');
        if (!isRemoved) {
          sumSup = roundQty(sumSup + it.totalAnzahl);
        }
        return { key: it.key, values, catArgb, status: rowSpec.status };
      });

      const supKey = group.supplierKey;
      const supBaseMap = baselineBom
        ? (baseLieferBySupMap.get(supKey) ?? new Map<string, string[]>())
        : null;
      const supRowDiffs = computeTableRowsDiff(
        supBaseMap,
        supRowsData.map((r) => ({
          key: r.key,
          cells: r.values.map(String),
          forceRemoved: r.status === 'removed',
          forceAdded: r.status === 'added',
        })),
        new Set([0, supCols.length - 1]),
        new Set([2, 6]),
        true
      );

      supRowsData.forEach((rd, idx) => {
        sr++;
        const row = wsSup.getRow(sr);
        row.height = estimateRowHeight(rd.values, estWidthsSup);
        const zebraBg = sr % 2 === 1 ? COLOR.zebraLight : COLOR.white;
        const rDiff = supRowDiffs[idx];

        rd.values.forEach((v, cIdx) => {
          const cell = row.getCell(cIdx + 1);
          const colSpec = supCols[cIdx];
          cell.value = v;
          cell.border = THIN_BORDER;
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: zebraBg } };
          cell.alignment = {
            vertical: 'top',
            horizontal: colSpec.align ?? (colSpec.isNumeric ? 'right' : 'left'),
            wrapText: Boolean(colSpec.wrap),
          };
          const baseFont: Partial<ExcelJS.Font> = {
            name: 'Calibri',
            size: 10,
            bold: Boolean(colSpec.bold),
            color: {
              argb: cIdx === 1 ? rd.catArgb : cIdx === 6 ? buyerArgb : COLOR.anthrazit,
            },
          };
          cell.font = baseFont;
          if (colSpec.isNumeric && typeof v === 'number') {
            cell.numFmt = cIdx === 0 ? '0' : qtyNumFmt(v);
          }
          applyExcelCellDiff(cell, v, rDiff, cIdx, baseFont);
        });
      });

      finalizeStyledDataSheet(wsSup, hdrSup, sr, supCols, [
        { colIdx1Based: 7, cachedSum: sumSup, labelColIdx1Based: 6 },
      ]);
      createdSheetsMeta.push({
        name: supSheetName,
        desc: `Einzelliste für ${group.buyerName} (${group.uniquePartsCount} Artikel, ${group.totalPieces} Stk)`,
      });
    });
  }

  // --- SHEET: Beistellteile – Gesamtübersicht ---
  if (options.includeAggregatedBeistell) {
    const showBuyer = options.includeBuyerColumn;
    const showLoc = options.includeInstallationLocation;

    const cols: DataColumnSpec[] = [
      { header: 'Pos.', minWidth: 6, maxWidth: 9, align: 'center', isNumeric: true },
      { header: 'Art.nr.', minWidth: 11, maxWidth: 18, bold: true },
      { header: 'Bez. 1', minWidth: 22, maxWidth: 36, wrap: true },
      { header: 'Typ', minWidth: 14, maxWidth: 20 },
      { header: 'Bez. 2 / Maße', minWidth: 18, maxWidth: 32, wrap: true },
      { header: 'Beschreibung', minWidth: 20, maxWidth: 34, wrap: true },
    ];
    const buyerColIdx = showBuyer ? cols.length : -1;
    if (showBuyer) cols.push({ header: 'Einkäufer', minWidth: 18, maxWidth: 28, bold: true });
    const catColIdx = cols.length;
    cols.push({ header: 'Kategorie', minWidth: 18, maxWidth: 28, bold: true });
    const qtyColIdx = cols.length;
    cols.push({ header: 'Gesamt', minWidth: 11, maxWidth: 16, align: 'right', isNumeric: true, bold: true });
    if (showLoc) {
      cols.push({ header: 'Verbaut in', minWidth: 32, maxWidth: 52, wrap: true });
    }
    cols.push({ header: 'Hinweis', minWidth: 18, maxWidth: 34, wrap: true });

    const sheetNameAgg = makeUniqueSheetName('Beistellteile_Gesamt', usedNames);
    const { ws: wsAgg, headerRowNumber: hdrAgg } = initStyledDataSheet(
      wb,
      sheetNameAgg,
      COLOR.beistellTab,
      'BEISTELLTEILE – GESAMTÜBERSICHT (SUMMIERT ÜBER ALLE BAUGRUPPEN)',
      `Projekt: ${projectLabel} | Stand: ${options.dateStr} | Kategorien: ${categoryFilterLabel}${showBuyer ? ` | Einkäufer: ${buyerFilterLabel}` : ''} | Ohne Doppelzählung`,
      cols,
      options.orientation,
      COLOR.anthrazit
    );

    let rIdx = hdrAgg;
    let sumAgg = 0;
    const estWidths = cols.map((c) => c.maxWidth ?? 26);

    const buildAggRowValues = (
      agg: AggregatedBeistellteil,
      idx: number,
      cfg: typeof ctx.beistellConfig
    ): (string | number)[] => {
      const buyer = getBuyerById(cfg, agg.buyerId);
      const cat = getCategoryById(cfg, agg.categoryId);
      const values: (string | number)[] = [
        idx + 1,
        agg.bauteilnummer || '-',
        agg.bezeichnung1 || '-',
        agg.isPhantom
          ? 'Phantombaugruppe'
          : agg.isAssembly
            ? 'Komplett-Baugruppe'
            : 'Einzelteil',
        agg.bezeichnung2 || '',
        agg.beschreibung || '',
      ];
      if (showBuyer) values.push(buyer ? buyer.name : '-');
      values.push(cat ? cat.name : '-', agg.totalAnzahl);
      if (showLoc) {
        const usageLines = agg.usages.map(
          (u) => `Pos ${u.item.objekt} (${u.totalAnzahl} Stk): ${u.parentLabel}`
        );
        if (agg.subsumedUsages.length > 0) {
          const subStr = agg.subsumedUsages
            .map((s) => `Pos ${s.item.objekt} in BG ${s.coveredByAncestor.objekt} (${s.totalAnzahl} Stk)`)
            .join(', ');
          usageLines.push(`[Nicht doppelt gezählt - in Beistell-BG: ${subStr}]`);
        }
        values.push(usageLines.join('\n'));
      }
      const phantomNoteText =
        agg.isPhantom && agg.phantomChildren.length > 0
          ? formatPhantomContainedPartsText(agg.phantomChildren)
          : '';
      values.push([agg.note, phantomNoteText].filter(Boolean).join('\n'));
      return values;
    };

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
        baseAggMap!.set(agg.key, buildAggRowValues(agg, idx, baselineBeistell).map(String));
      });
    }

    const currAggRows = aggregated.map((agg, idx) => ({
      agg,
      values: buildAggRowValues(agg, idx, ctx.beistellConfig),
    }));
    const aggRowDiffs = computeTableRowsDiff(
      baseAggMap,
      currAggRows.map((r) => ({ key: r.agg.key, cells: r.values.map(String) })),
      new Set([0]),
      new Set([1, qtyColIdx])
    );

    currAggRows.forEach(({ agg, values }, idx) => {
      rIdx++;
      const buyer = getBuyerById(ctx.beistellConfig, agg.buyerId);
      const cat = getCategoryById(ctx.beistellConfig, agg.categoryId);
      const buyerArgb = hexToArgb(buyer?.color, COLOR.muted);
      const catArgb = hexToArgb(cat?.color, COLOR.muted);
      sumAgg = roundQty(sumAgg + agg.totalAnzahl);

      const row = wsAgg.getRow(rIdx);
      row.height = estimateRowHeight(values, estWidths);
      const rowBg = agg.isPhantom
        ? COLOR.phantomBg
        : agg.isAssembly
          ? COLOR.beistellSoft
          : rIdx % 2 === 1
            ? COLOR.zebraBeistell
            : COLOR.white;
      const rDiff = aggRowDiffs[idx];

      values.forEach((v, cIdx) => {
        const cell = row.getCell(cIdx + 1);
        const colSpec = cols[cIdx];
        cell.value = v;
        cell.border = THIN_BORDER;
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: rowBg } };
        cell.alignment = {
          vertical: 'top',
          horizontal: colSpec.align ?? (colSpec.isNumeric ? 'right' : 'left'),
          wrapText: Boolean(colSpec.wrap),
        };
        const baseFont: Partial<ExcelJS.Font> = {
          name: 'Calibri',
          size: 10,
          bold: agg.isPhantom
            ? false
            : Boolean(colSpec.bold) || (agg.isAssembly && cIdx === 2),
          italic: agg.isPhantom,
          color: {
            argb: agg.isPhantom
              ? COLOR.phantomText
              : cIdx === buyerColIdx
                ? buyerArgb
                : cIdx === catColIdx
                  ? catArgb
                  : cIdx === qtyColIdx
                    ? COLOR.beistellDark
                    : COLOR.anthrazit,
          },
        };
        cell.font = baseFont;
        if (colSpec.isNumeric && typeof v === 'number') {
          cell.numFmt = cIdx === 0 ? '0' : qtyNumFmt(v);
        }
        applyExcelCellDiff(cell, v, rDiff, cIdx, baseFont);
      });
    });

    finalizeStyledDataSheet(wsAgg, hdrAgg, rIdx, cols, [
      { colIdx1Based: qtyColIdx + 1, cachedSum: sumAgg, labelColIdx1Based: qtyColIdx },
    ]);
    createdSheetsMeta.push({
      name: sheetNameAgg,
      desc: `Summierte Beistellteile (${aggregated.length} Artikel, ${sumAgg} Stk)`,
    });
  }

  // --- SHEET: Beistellteile – Nach Baugruppen ---
  if (options.includeByAssemblyBeistell) {
    const showBuyer = options.includeBuyerColumn;
    const showLoc = options.includeInstallationLocation;
    const isRolledUp = options.byAssemblySummaryLevel > 0;

    const cols: DataColumnSpec[] = [
      { header: 'BG Objekt', minWidth: 10, maxWidth: 15, bold: true },
      { header: 'BG Art.nr.', minWidth: 11, maxWidth: 16 },
      { header: 'BG Bez.', minWidth: 22, maxWidth: 34, wrap: true, bold: true },
      { header: 'BG Anz.', minWidth: 9, maxWidth: 12, align: 'right', isNumeric: true },
      { header: isRolledUp ? 'Pos.' : 'Objekt', minWidth: 9, maxWidth: 16, align: isRolledUp ? 'center' : 'left', isNumeric: isRolledUp },
      { header: 'Art.nr.', minWidth: 11, maxWidth: 18, bold: true },
      { header: 'Bez. 1', minWidth: 22, maxWidth: 34, wrap: true },
      { header: 'Bez. 2 / Maße', minWidth: 18, maxWidth: 30, wrap: true },
      { header: 'Beschreibung', minWidth: 18, maxWidth: 32, wrap: true },
    ];
    const buyerColIdx = showBuyer ? cols.length : -1;
    if (showBuyer) cols.push({ header: 'Einkäufer', minWidth: 18, maxWidth: 28, bold: true });
    const catColIdx = cols.length;
    cols.push({ header: 'Kategorie', minWidth: 18, maxWidth: 28, bold: true });
    if (showLoc) cols.push({ header: 'Einbauort', minWidth: 26, maxWidth: 44, wrap: true });
    const qtyBgColIdx = cols.length;
    cols.push({ header: 'Anz./BG', minWidth: 10, maxWidth: 14, align: 'right', isNumeric: true });
    const qtyTotalColIdx = cols.length;
    cols.push({ header: 'Gesamt', minWidth: 11, maxWidth: 16, align: 'right', isNumeric: true, bold: true });
    cols.push({ header: 'Hinweis', minWidth: 18, maxWidth: 32, wrap: true });

    const sheetNameAsm = makeUniqueSheetName('Beistellteile_Baugruppen', usedNames);
    const { ws: wsAsm, headerRowNumber: hdrAsm } = initStyledDataSheet(
      wb,
      sheetNameAsm,
      COLOR.beistellTab,
      `BEISTELLTEILE – NACH BAUGRUPPEN (${summaryLevelLabel.toUpperCase()})`,
      `Projekt: ${projectLabel} | Stand: ${options.dateStr} | ${byAssembly.length} Baugruppen | Filtern Sie nach „BG Objekt“ oder „BG Bezeichnung“`,
      cols,
      options.orientation,
      COLOR.charcoal
    );

    let rIdx = hdrAsm;
    let sumByAsm = 0;
    const estWidths = cols.map((c) => c.maxWidth ?? 24);

    const buildAsmRowValues = (
      group: AssemblyBeistellGroup,
      entry: AssemblyBeistellGroup['entries'][number],
      eIdx: number,
      cfg: typeof ctx.beistellConfig
    ): (string | number)[] => {
      const buyer = getBuyerById(cfg, entry.buyerId);
      const cat = getCategoryById(cfg, entry.categoryId);
      const asmSuffix = entry.isPhantom
        ? ' [Phantombaugruppe]'
        : entry.isCompleteAssembly
          ? ' [Komplett-BG]'
          : '';
      const phantomNoteText =
        entry.isPhantom && entry.phantomChildren.length > 0
          ? formatPhantomContainedPartsText(entry.phantomChildren)
          : '';
      const combinedNote = [entry.note, phantomNoteText].filter(Boolean).join('\n');
      const values: (string | number)[] = [
        group.assemblyItem.objekt,
        group.assemblyItem.bauteilnummer || '-',
        `${group.assemblyItem.bezeichnung1}${group.assemblyItem.bezeichnung2 ? ' - ' + group.assemblyItem.bezeichnung2 : ''}`,
        group.assemblyItem.totalAnzahl,
        isRolledUp ? eIdx + 1 : entry.item.objekt,
        entry.item.bauteilnummer || '-',
        `${entry.item.bezeichnung1}${asmSuffix}`,
        entry.item.bezeichnung2 || '',
        entry.item.beschreibung || '',
      ];
      if (showBuyer) values.push(buyer ? buyer.name : '-');
      values.push(cat ? cat.name : '-');
      if (showLoc) values.push(entry.relativePath);
      values.push(entry.anzahlPerAssembly, entry.totalAnzahl, combinedNote);
      return values;
    };

    let baseAsmFlatMap: Map<string, string[]> | null = null;
    if (baselineBom && baselineBeistell) {
      baseAsmFlatMap = new Map<string, string[]>();
      const baseGroups = buildBeistellteileByAssembly(
        baselineBom,
        baselineBeistell,
        baselineIncludeDoc,
        effectiveListSort,
        options.byAssemblySummaryLevel,
        options.selectedBuyerIds,
        options.selectedCategoryIds
      );
      for (const bg of baseGroups) {
        bg.entries.forEach((entry, eIdx) => {
          baseAsmFlatMap!.set(
            `${bg.assemblyItem.id}::${entry.rowKey}`,
            buildAsmRowValues(bg, entry, eIdx, baselineBeistell).map(String)
          );
        });
      }
    }

    const flatAsmRows: {
      key: string;
      gIdx: number;
      eIdx: number;
      entry: AssemblyBeistellGroup['entries'][number];
      values: (string | number)[];
    }[] = [];

    byAssembly.forEach((group, gIdx) => {
      group.entries.forEach((entry, eIdx) => {
        const values = buildAsmRowValues(group, entry, eIdx, ctx.beistellConfig);
        sumByAsm = roundQty(sumByAsm + entry.totalAnzahl);
        flatAsmRows.push({
          key: `${group.assemblyItem.id}::${entry.rowKey}`,
          gIdx,
          eIdx,
          entry,
          values,
        });
      });
    });

    const asmRowDiffs = computeTableRowsDiff(
      baseAsmFlatMap,
      flatAsmRows.map((r) => ({ key: r.key, cells: r.values.map(String) })),
      isRolledUp ? new Set([4]) : new Set(),
      new Set([0, 1, 3, 5, qtyBgColIdx, qtyTotalColIdx])
    );

    flatAsmRows.forEach(({ gIdx, eIdx, entry, values }, flatIdx) => {
      rIdx++;
      const groupBg = gIdx % 2 === 0 ? COLOR.white : COLOR.zebraLight;
      const buyer = getBuyerById(ctx.beistellConfig, entry.buyerId);
      const cat = getCategoryById(ctx.beistellConfig, entry.categoryId);
      const buyerArgb = hexToArgb(buyer?.color, COLOR.muted);
      const catArgb = hexToArgb(cat?.color, COLOR.muted);

      const row = wsAsm.getRow(rIdx);
      row.height = estimateRowHeight(values, estWidths);
      const entryRowBg = entry.isPhantom ? COLOR.phantomBg : groupBg;
      const rDiff = asmRowDiffs[flatIdx];

      values.forEach((v, cIdx) => {
        const cell = row.getCell(cIdx + 1);
        const colSpec = cols[cIdx];
        cell.value = v;
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: entryRowBg } };
        cell.border = {
          ...THIN_BORDER,
          ...(eIdx === 0 && gIdx > 0
            ? { top: { style: 'thin', color: { argb: COLOR.borderDark } } }
            : {}),
        };
        cell.alignment = {
          vertical: 'top',
          horizontal: colSpec.align ?? (colSpec.isNumeric ? 'right' : 'left'),
          wrapText: Boolean(colSpec.wrap),
        };
        const baseFont: Partial<ExcelJS.Font> = {
          name: 'Calibri',
          size: 10,
          bold: entry.isPhantom ? false : Boolean(colSpec.bold),
          italic: entry.isPhantom,
          color: {
            argb: entry.isPhantom
              ? COLOR.phantomText
              : cIdx === 0
                ? COLOR.petrolDark
                : cIdx === buyerColIdx
                  ? buyerArgb
                  : cIdx === catColIdx
                    ? catArgb
                    : cIdx === qtyTotalColIdx
                      ? COLOR.beistellDark
                      : COLOR.anthrazit,
          },
        };
        cell.font = baseFont;
        if (colSpec.isNumeric && typeof v === 'number') {
          cell.numFmt = cIdx === 4 && isRolledUp ? '0' : qtyNumFmt(v);
        }
        applyExcelCellDiff(cell, v, rDiff, cIdx, baseFont);
      });
    });

    finalizeStyledDataSheet(wsAsm, hdrAsm, rIdx, cols, [
      { colIdx1Based: qtyTotalColIdx + 1, cachedSum: sumByAsm, labelColIdx1Based: qtyBgColIdx + 1 },
    ]);
    createdSheetsMeta.push({
      name: sheetNameAsm,
      desc: `Aufschlüsselung nach Baugruppen (${summaryLevelLabel}, ${byAssembly.length} Baugruppen)`,
    });
  }

  // --- SHEET: Befestigungsmaterial ---
  if (options.includeFastenersList) {
    const showLoc = options.includeInstallationLocation;
    const cols: DataColumnSpec[] = [
      { header: 'Pos.', minWidth: 6, maxWidth: 9, align: 'center', isNumeric: true },
      { header: 'Art.nr.', minWidth: 11, maxWidth: 18, bold: true },
      { header: 'Bez. 1', minWidth: 22, maxWidth: 34, wrap: true },
      { header: 'Bez. 2 / Maße', minWidth: 18, maxWidth: 30, wrap: true },
      { header: 'Beschreibung', minWidth: 22, maxWidth: 36, wrap: true },
      { header: 'Gesamt', minWidth: 11, maxWidth: 16, align: 'right', isNumeric: true, bold: true },
      { header: 'In Beistell-BG', minWidth: 13, maxWidth: 16, align: 'right', isNumeric: true },
      { header: 'Außerhalb BG', minWidth: 13, maxWidth: 16, align: 'right', isNumeric: true },
    ];
    if (showLoc) {
      cols.push({ header: 'Verbaut in', minWidth: 32, maxWidth: 52, wrap: true });
    }
    cols.push({ header: 'Hinweis', minWidth: 18, maxWidth: 32, wrap: true });

    const sheetNameFast = makeUniqueSheetName('Befestigungsmaterial', usedNames);
    const { ws: wsFast, headerRowNumber: hdrFast } = initStyledDataSheet(
      wb,
      sheetNameFast,
      COLOR.petrolDark,
      'BEFESTIGUNGSMATERIAL – SCHRAUBEN- & NORMTEILELISTE',
      `Projekt: ${projectLabel} | Umfang: ${fastenerScopeLabel} | Suchbegriffe: ${ctx.fastenerConfig.keywords.join(', ') || '-'}`,
      cols,
      options.orientation,
      COLOR.petrol
    );

    let rIdx = hdrFast;
    let sumTotal = 0;
    let sumInBg = 0;
    let sumOutBg = 0;
    const estWidths = cols.map((c) => c.maxWidth ?? 26);

    const buildFastRowValues = (f: AggregatedFastener, idx: number): (string | number)[] => {
      const values: (string | number)[] = [
        idx + 1,
        f.bauteilnummer || '-',
        f.bezeichnung1 || '-',
        f.bezeichnung2 || '',
        f.beschreibung || '',
        f.totalAnzahl,
        f.inBeistellBgAnzahl,
        f.outsideBeistellBgAnzahl,
      ];
      if (showLoc) {
        const usageLines = f.usages
          .map(
            (u) =>
              `Pos ${u.item.objekt} (${u.totalAnzahl} Stk${u.coveredByBeistellBg ? ', in BG ' + u.coveredByBeistellBg.objekt : ''}): ${u.parentLabel}`
          )
          .join('\n');
        values.push(usageLines);
      }
      values.push(f.note || '');
      return values;
    };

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
        baseFastMap!.set(f.key, buildFastRowValues(f, idx).map(String));
      });
    }

    const currFastRows = fasteners.map((f, idx) => ({ f, values: buildFastRowValues(f, idx) }));
    const fastRowDiffs = computeTableRowsDiff(
      baseFastMap,
      currFastRows.map((r) => ({ key: r.f.key, cells: r.values.map(String) })),
      new Set([0]),
      new Set([1, 5, 6, 7])
    );

    currFastRows.forEach(({ f, values }, idx) => {
      rIdx++;
      sumTotal = roundQty(sumTotal + f.totalAnzahl);
      sumInBg = roundQty(sumInBg + f.inBeistellBgAnzahl);
      sumOutBg = roundQty(sumOutBg + f.outsideBeistellBgAnzahl);

      const row = wsFast.getRow(rIdx);
      row.height = estimateRowHeight(values, estWidths);
      const zebraBg = rIdx % 2 === 1 ? COLOR.petrolSoft : COLOR.white;
      const rDiff = fastRowDiffs[idx];

      values.forEach((v, cIdx) => {
        const cell = row.getCell(cIdx + 1);
        const colSpec = cols[cIdx];
        cell.value = v;
        cell.border = THIN_BORDER;
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: zebraBg } };
        cell.alignment = {
          vertical: 'top',
          horizontal: colSpec.align ?? (colSpec.isNumeric ? 'right' : 'left'),
          wrapText: Boolean(colSpec.wrap),
        };
        const baseFont: Partial<ExcelJS.Font> = {
          name: 'Calibri',
          size: 10,
          bold: Boolean(colSpec.bold),
          color: { argb: cIdx === 5 ? COLOR.petrolDark : COLOR.anthrazit },
        };
        cell.font = baseFont;
        if (colSpec.isNumeric && typeof v === 'number') {
          cell.numFmt = cIdx === 0 ? '0' : qtyNumFmt(v);
        }
        applyExcelCellDiff(cell, v, rDiff, cIdx, baseFont);
      });
    });

    finalizeStyledDataSheet(wsFast, hdrFast, rIdx, cols, [
      { colIdx1Based: 6, cachedSum: sumTotal, labelColIdx1Based: 5 },
      { colIdx1Based: 7, cachedSum: sumInBg },
      { colIdx1Based: 8, cachedSum: sumOutBg },
    ]);
    createdSheetsMeta.push({
      name: sheetNameFast,
      desc: `Schrauben- & Normteileliste (${fasteners.length} Artikel, ${sumTotal} Stk)`,
    });
  }

  // --- SHEET: Gesamtstückliste (farblich markiert + Excel-Gliederungsebenen, immer nach Nummerierung) ---
  if (options.includeFullBomHighlighted) {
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

    const showBuyer = options.includeBuyerColumn;
    const cols: DataColumnSpec[] = [
      { header: 'Objekt', minWidth: 16, maxWidth: 28, bold: true },
      { header: 'Ebene', minWidth: 7, maxWidth: 9, align: 'center', isNumeric: true },
      { header: 'Art.nr.', minWidth: 11, maxWidth: 18, bold: true },
      { header: 'Anz.', minWidth: 8, maxWidth: 11, align: 'right', isNumeric: true },
      { header: 'Ges.', minWidth: 9, maxWidth: 12, align: 'right', isNumeric: true, bold: true },
      { header: 'Bez. 1', minWidth: 22, maxWidth: 36, wrap: true },
      { header: 'Bez. 2 / Maße', minWidth: 18, maxWidth: 32, wrap: true },
      { header: 'Beschreibung', minWidth: 20, maxWidth: 34, wrap: true },
      { header: 'Status', minWidth: 15, maxWidth: 22, align: 'center', bold: true },
    ];
    const buyerColIdx = showBuyer ? cols.length : -1;
    if (showBuyer) cols.push({ header: 'Einkäufer', minWidth: 18, maxWidth: 28, bold: true });
    const catColIdx = cols.length;
    cols.push({ header: 'Kategorie', minWidth: 18, maxWidth: 26, bold: true });
    cols.push({ header: 'Hinweis', minWidth: 18, maxWidth: 32, wrap: true });

    const sheetNameBom = makeUniqueSheetName('Gesamtstückliste', usedNames);
    const { ws: wsBom, headerRowNumber: hdrBom } = initStyledDataSheet(
      wb,
      sheetNameBom,
      COLOR.slate,
      'GESAMTSTÜCKLISTE (BEISTELLTEILE FARBLICH MARKIERT)',
      `Projekt: ${projectLabel} | ${flatRows.length} Positionen | Grün = Beistellteil · Gelb/Rot = Revisionsänderung · Excel-Gliederung links zum Auf-/Zuklappen der Ebenen`,
      cols,
      options.orientation,
      COLOR.anthrazit
    );

    let rIdx = hdrBom;
    let maxOutlineLevel = 0;
    const estWidths = cols.map((c) => c.maxWidth ?? 26);

    const buildBomExcelRowValues = (
      r: (typeof flatRows)[number],
      srcBom: typeof ctx.bom,
      srcCfg: typeof ctx.beistellConfig,
      srcIncDoc: boolean
    ): (string | number)[] => {
      const isB = r.isBeistellteil;
      const isCovered = r.coveredByBeistellAncestor !== null;
      const buyer =
        isB && showBuyer ? getBuyerById(srcCfg, getItemBuyerId(r.item, srcCfg)) : null;
      const cat = isB ? getCategoryById(srcCfg, getItemCategoryId(r.item, srcCfg)) : null;
      const isPhantomRow =
        isB && r.hasVisibleChildren && isItemPhantomAssembly(r.item, srcCfg);
      const isRemovedRow = r.item.removalStatus === 'strikethrough';
      const status = isRemovedRow
        ? 'ENTFERNT'
        : isB
          ? isPhantomRow
            ? 'PHANTOM-BG'
            : r.hasVisibleChildren
              ? 'BEISTELL-BG'
              : 'BEISTELLTEIL'
          : isCovered
            ? `in BG ${r.coveredByBeistellAncestor!.objekt}`
            : r.hasBeistellteilDescendant
              ? 'enthält BT'
              : '';
      const baseNote = getBeistellteilNote(r.item, srcCfg);
      const phantomNote = isPhantomRow
        ? formatPhantomContainedPartsText(
          getPhantomContainedParts([r.item], srcBom, srcCfg, srcIncDoc)
        )
        : '';
      const indent = r.item.depth > 1 ? '  '.repeat(r.item.depth - 1) : '';
      const values: (string | number)[] = [
        `${indent}${r.item.objekt}`,
        r.item.depth,
        r.item.bauteilnummer || '-',
        isRemovedRow ? String(r.item.anzahl) : r.item.anzahl,
        isRemovedRow ? String(r.item.totalAnzahl) : r.item.totalAnzahl,
        r.item.bezeichnung1 || '',
        r.item.bezeichnung2 || '',
        r.item.beschreibung || '',
        status,
      ];
      if (showBuyer) values.push(buyer ? buyer.name : '');
      values.push(cat ? cat.name : '', [baseNote, phantomNote].filter(Boolean).join('\n'));
      return values;
    };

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
      for (const br of baseFlat) {
        baseBomMap.set(
          br.item.id,
          buildBomExcelRowValues(br, baselineBom, baselineBeistell, baselineIncludeDoc).map(String)
        );
      }
    }

    const currBomRows = flatRows.map((r) => ({
      r,
      values: buildBomExcelRowValues(r, ctx.bom, ctx.beistellConfig, ctx.includeDoc),
    }));
    const bomRowDiffs = computeTableRowsDiff(
      baseBomMap,
      currBomRows.map((x) => ({
        key: x.r.item.id,
        cells: x.values.map(String),
        forceRemoved: x.r.item.removalStatus === 'strikethrough',
      })),
      new Set(),
      new Set([0, 1, 2, 3, 4]),
      true
    );

    currBomRows.forEach(({ r, values }, idx) => {
      rIdx++;
      const isB = r.isBeistellteil;
      const isCovered = r.coveredByBeistellAncestor !== null;
      const buyer =
        isB && showBuyer
          ? getBuyerById(ctx.beistellConfig, getItemBuyerId(r.item, ctx.beistellConfig))
          : null;
      const cat = isB
        ? getCategoryById(ctx.beistellConfig, getItemCategoryId(r.item, ctx.beistellConfig))
        : null;
      const isPhantomRow =
        isB && r.hasVisibleChildren && isItemPhantomAssembly(r.item, ctx.beistellConfig);

      const row = wsBom.getRow(rIdx);
      row.height = estimateRowHeight(values, estWidths);
      const ol = Math.min(6, Math.max(0, r.item.depth - 1));
      if (ol > 0) {
        row.outlineLevel = ol;
        if (ol > maxOutlineLevel) maxOutlineLevel = ol;
      }

      const rowBg = isPhantomRow
        ? COLOR.phantomBg
        : isB
          ? COLOR.beistellFill
          : isCovered
            ? COLOR.beistellSoft
            : r.item.depth === 1
              ? COLOR.level1Bg
              : COLOR.white;

      const buyerArgb = hexToArgb(buyer?.color, COLOR.muted);
      const catArgb = hexToArgb(cat?.color, COLOR.muted);
      const rDiff = bomRowDiffs[idx];

      values.forEach((v, cIdx) => {
        const cell = row.getCell(cIdx + 1);
        const colSpec = cols[cIdx];
        cell.value = v;
        cell.border = THIN_BORDER;
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: rowBg } };
        cell.alignment = {
          vertical: 'top',
          horizontal: colSpec.align ?? (colSpec.isNumeric ? 'right' : 'left'),
          wrapText: Boolean(colSpec.wrap),
        };
        const baseBold =
          Boolean(colSpec.bold) ||
          r.item.depth === 1 ||
          (isB && (cIdx === 0 || cIdx === 2 || cIdx === 8));
        const baseFont: Partial<ExcelJS.Font> = {
          name: 'Calibri',
          size: 10,
          bold: isPhantomRow ? false : baseBold && !isCovered,
          italic: isPhantomRow || (isCovered && cIdx === 8),
          color: {
            argb: isPhantomRow
              ? COLOR.phantomText
              : isB
                ? cIdx === buyerColIdx
                  ? buyerArgb
                  : cIdx === catColIdx
                    ? catArgb
                    : COLOR.beistellDark
                : isCovered
                  ? cIdx === 8
                    ? COLOR.beistellText
                    : COLOR.muted
                  : cIdx === 8 && r.hasBeistellteilDescendant
                    ? COLOR.beistellTab
                    : COLOR.anthrazit,
          },
        };
        cell.font = baseFont;
        if (colSpec.isNumeric && typeof v === 'number') {
          cell.numFmt = cIdx === 1 ? '0' : qtyNumFmt(v);
        }
        applyExcelCellDiff(cell, v, rDiff, cIdx, baseFont);
      });
    });

    // Set outlineLevelRow strictly above max row outlineLevel so Excel shows outline buttons
    // without falsely marking visible rows as collapsed="1".
    if (maxOutlineLevel > 0) {
      wsBom.properties.outlineLevelRow = Math.min(7, maxOutlineLevel + 1);
    }

    finalizeStyledDataSheet(wsBom, hdrBom, rIdx, cols);
    createdSheetsMeta.push({
      name: sheetNameBom,
      desc: `Hierarchische Gesamtstückliste mit farblich markierten Beistellteilen (${flatRows.length} Pos.)`,
    });
  }

  // --- POPULATE SHEET 0: Übersicht / Deckblatt (STAG Corporate Design + Logo) ---
  if (wsOverview) {
    wsOverview.views = [{ showGridLines: false }];
    wsOverview.columns = [
      { width: 32 },
      { width: 42 },
      { width: 38 },
      { width: 16 },
      { width: 18 },
    ];

    // Row 1-2: Header banner + STAG logo top-right
    wsOverview.mergeCells('A1:C1');
    wsOverview.mergeCells('A2:C2');
    wsOverview.getRow(1).height = 28;
    wsOverview.getRow(2).height = 20;
    wsOverview.getRow(3).height = 6;

    const mainTitle = isLieferabstimmungOnlyReport
      ? 'LIEFERABSTIMMUNG: TEILE NACH LIEFERANTEN'
      : isFastenerOnlyReport
        ? 'BEFESTIGUNGSMATERIAL – GESAMTÜBERSICHT'
        : 'LIEFERANTEN-ÜBERSICHT: BEISTELLTEILE & STÜCKLISTE';

    const cA1 = wsOverview.getCell('A1');
    cA1.value = mainTitle;
    cA1.font = { name: 'Calibri', size: 15, bold: true, color: { argb: COLOR.anthrazit } };
    cA1.alignment = { vertical: 'middle', horizontal: 'left' };

    const cA2 = wsOverview.getCell('A2');
    cA2.value = projectLabel;
    cA2.font = { name: 'Calibri', size: 11.5, bold: true, color: { argb: COLOR.petrolDark } };
    cA2.alignment = { vertical: 'middle', horizontal: 'left' };

    // STAG Petrol accent line across row 3
    for (let c = 1; c <= 5; c++) {
      wsOverview.getRow(3).getCell(c).fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: COLOR.petrol },
      };
    }

    // Embed STAG PNG logo in top-right (D1:E2) using twoCellAnchor with exact EMU offsets
    // for strict ECMA-376 OOXML validity and crisp 800x255 (3.14:1) aspect ratio
    try {
      const imgId = wb.addImage({
        base64: STAG_LOGO_DATA_URL,
        extension: 'png',
      });
      wsOverview.addImage(imgId, {
        tl: {
          nativeCol: 3,
          nativeColOff: 628650,
          nativeRow: 0,
          nativeRowOff: 38100,
        } as unknown as ExcelJS.Anchor,
        br: {
          nativeCol: 4,
          nativeColOff: 1190625,
          nativeRow: 1,
          nativeRowOff: 215900,
        } as unknown as ExcelJS.Anchor,
        editAs: 'oneCell',
      });
    } catch {
      // Ignore if image embedding fails in non-standard environment
    }

    let r = 5;

    const addSectionHeader = (label: string) => {
      wsOverview!.mergeCells(`A${r}:E${r}`);
      const row = wsOverview!.getRow(r);
      row.height = 22;
      const cell = row.getCell(1);
      cell.value = label;
      cell.font = { name: 'Calibri', size: 10.5, bold: true, color: { argb: COLOR.white } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLOR.anthrazit } };
      cell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
      r++;
    };

    // Metadata section (Revision directly ABOVE Datum!)
    addSectionHeader('DOKUMENTDATEN & EXPORTEINSTELLUNGEN');
    const metaPairs: [string, string][] = [
      ['Projekt / Anlage', projectLabel],
      ['Auftrags- / Projektnummer', options.orderNumber || '-'],
      ['Lieferant / Empfänger', options.supplierName || '-'],
      ['Bearbeiter', options.authorName || '-'],
    ];
    if (revDisplay) {
      metaPairs.push([
        'Revision',
        baselineEntry
          ? `${revDisplay} (Vergleichsbasis: ${formatRevisionDisplay(baselineEntry.revision)})`
          : revDisplay,
      ]);
    }
    metaPairs.push(
      ['Datum', options.dateStr],
      ['Quelldatei', ctx.bom.fileName],
      ['DOC-Nummern', ctx.includeDoc ? 'Mitberücksichtigt' : 'Ausgeblendet (nur Artikelnummern)']
    );
    if (baselineEntry) {
      metaPairs.push([
        'Änderungsmarkierung',
        'Gelbe Zeilen = seit Freigabe geändert/neu · Rote Textteile = geänderte Werte/Texte',
      ]);
    }
    if (!isFastenerOnlyReport) {
      if (options.includeBuyerColumn || options.includeLieferabstimmung) {
        metaPairs.push(['Einkäufer-Filter', buyerFilterLabel]);
      }
      metaPairs.push(['Kategorien-Filter', categoryFilterLabel]);
    }
    if (options.includeByAssemblyBeistell) {
      metaPairs.push(['Baugruppen-Aufsummierung', summaryLevelLabel]);
    }
    if (options.includeFastenersList) {
      metaPairs.push(['Befestigungsmaterial-Umfang', fastenerScopeLabel]);
    }
    if (options.generalNote.trim()) {
      metaPairs.push(['Hinweis', options.generalNote.trim()]);
    }

    for (const [k, v] of metaPairs) {
      wsOverview.mergeCells(`B${r}:E${r}`);
      const row = wsOverview.getRow(r);
      row.height = 19;
      const c1 = row.getCell(1);
      const c2 = row.getCell(2);
      c1.value = k;
      c2.value = v;
      const isRevRow = k === 'Revision';
      const isLegendRow = k === 'Änderungsmarkierung';
      c1.font = { name: 'Calibri', size: 10, bold: true, color: { argb: isRevRow ? COLOR.petrolDark : COLOR.muted } };
      c2.font = {
        name: 'Calibri',
        size: 10,
        bold: isRevRow || isLegendRow,
        color: { argb: isLegendRow ? COLOR.revRed : isRevRow ? COLOR.petrolDark : COLOR.anthrazit },
      };
      c1.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: isLegendRow ? COLOR.revYellow : COLOR.zebraLight },
      };
      c2.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: isLegendRow ? COLOR.revYellow : isRevRow ? COLOR.petrolSoft : COLOR.white },
      };
      c1.alignment = { vertical: 'middle', indent: 1 };
      c2.alignment = { vertical: 'middle', wrapText: true };
      for (let c = 1; c <= 5; c++) row.getCell(c).border = THIN_BORDER;
      r++;
    }

    r++;

    // KPI Summary Section
    addSectionHeader('KENNZAHLEN');
    const kpiRows: [string, number][] = [];
    if (options.includeAggregatedBeistell || options.includeByAssemblyBeistell) {
      kpiRows.push(['Beistell-Artikel (eindeutig)', aggregated.length]);
      kpiRows.push([
        'Gesamtstückzahl Beistellteile',
        roundQty(aggregated.reduce((s, a) => s + a.totalAnzahl, 0)),
      ]);
      kpiRows.push(['Betroffene Baugruppen', byAssembly.length]);
    }
    if (options.includeLieferabstimmung) {
      kpiRows.push(['Lieferanten / Einkäufer (Lieferabstimmung)', lieferabstimmungGroups.length]);
      kpiRows.push([
        'Positionen gesamt (Lieferabstimmung)',
        lieferabstimmungGroups.reduce((s, g) => s + g.uniquePartsCount, 0),
      ]);
      kpiRows.push([
        'Gesamtstückzahl (Lieferabstimmung)',
        roundQty(lieferabstimmungGroups.reduce((s, g) => s + g.totalPieces, 0)),
      ]);
    }
    if (options.includeFastenersList) {
      kpiRows.push(['Befestigungsartikel (eindeutig)', fasteners.length]);
      kpiRows.push([
        'Gesamtstückzahl Befestigungsmaterial',
        roundQty(fasteners.reduce((s, f) => s + f.totalAnzahl, 0)),
      ]);
    }

    for (const [label, val] of kpiRows) {
      const row = wsOverview.getRow(r);
      row.height = 20;
      const c1 = row.getCell(1);
      const c2 = row.getCell(2);
      c1.value = label;
      c2.value = val;
      c1.font = { name: 'Calibri', size: 10, bold: true, color: { argb: COLOR.anthrazit } };
      c2.font = { name: 'Calibri', size: 11, bold: true, color: { argb: COLOR.petrolDark } };
      c1.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLOR.petrolSoft } };
      c2.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLOR.petrolSoft } };
      c1.alignment = { vertical: 'middle', indent: 1 };
      c2.alignment = { vertical: 'middle', horizontal: 'right' };
      c2.numFmt = qtyNumFmt(val);
      c1.border = THIN_BORDER;
      c2.border = THIN_BORDER;
      r++;
    }

    // Supplier Overview table if Lieferabstimmung included
    if (options.includeLieferabstimmung && lieferabstimmungGroups.length > 0) {
      r++;
      addSectionHeader('LIEFERANTEN-ÜBERBLICK (LIEFERABSTIMMUNG)');
      const tblHead = wsOverview.getRow(r);
      tblHead.height = 22;
      ['Lieferant / Einkäufer', 'Zuständigkeit', 'Enthaltene Kategorien', 'Artikel', 'Gesamt Stk'].forEach(
        (h, i) => {
          const cell = tblHead.getCell(i + 1);
          cell.value = h;
          cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: COLOR.white } };
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLOR.petrol } };
          cell.alignment = { vertical: 'middle', horizontal: i >= 3 ? 'right' : 'left' };
          cell.border = HEADER_BORDER;
        }
      );
      r++;

      for (const g of lieferabstimmungGroups) {
        const row = wsOverview.getRow(r);
        row.height = 20;
        const bArgb = hexToArgb(g.buyerColor, COLOR.anthrazit);
        const vals: (string | number)[] = [
          g.buyerName,
          g.buyerDescription || '-',
          g.categorySummary.map((c) => `${c.categoryName} (${c.count})`).join(', '),
          g.uniquePartsCount,
          g.totalPieces,
        ];
        vals.forEach((v, i) => {
          const cell = row.getCell(i + 1);
          cell.value = v;
          cell.border = THIN_BORDER;
          cell.alignment = { vertical: 'middle', horizontal: i >= 3 ? 'right' : 'left', wrapText: i === 2 };
          cell.font = {
            name: 'Calibri',
            size: 10,
            bold: i === 0 || i >= 3,
            color: { argb: i === 0 ? bArgb : COLOR.anthrazit },
          };
          if (typeof v === 'number') cell.numFmt = qtyNumFmt(v);
        });
        r++;
      }
    }

    // Sheet Table of Contents
    if (createdSheetsMeta.length > 0) {
      r++;
      addSectionHeader('ENTHALTENE TABELLENBLÄTTER');
      for (const sm of createdSheetsMeta) {
        wsOverview.mergeCells(`B${r}:E${r}`);
        const row = wsOverview.getRow(r);
        row.height = 19;
        const c1 = row.getCell(1);
        const c2 = row.getCell(2);
        c1.value = sm.name;
        c2.value = sm.desc;
        c1.font = { name: 'Calibri', size: 10, bold: true, color: { argb: COLOR.petrolDark } };
        c2.font = { name: 'Calibri', size: 10, color: { argb: COLOR.anthrazit } };
        c1.alignment = { vertical: 'middle', indent: 1 };
        c2.alignment = { vertical: 'middle' };
        for (let c = 1; c <= 5; c++) row.getCell(c).border = THIN_BORDER;
        r++;
      }
    }
  }

  const fileName = buildExportFileName(
    projectLabel,
    ctx.bom.fileName,
    options,
    revState,
    'xlsx'
  );
  const rawBuffer = await wb.xlsx.writeBuffer();
  const buffer =
    rawBuffer instanceof ArrayBuffer
      ? rawBuffer
      : (rawBuffer as Uint8Array).buffer.slice(
        (rawBuffer as Uint8Array).byteOffset,
        (rawBuffer as Uint8Array).byteOffset + (rawBuffer as Uint8Array).byteLength
      );

  return {
    fileName,
    buffer: buffer as ArrayBuffer,
    sheetNames: wb.worksheets.map((w) => w.name),
  };
}

export async function generateSupplierExcel(
  options: PdfExportOptions,
  ctx: PdfExportContext
): Promise<string> {
  const { fileName, buffer } = await buildSupplierExcelWorkbook(options, ctx);
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return fileName;
}
