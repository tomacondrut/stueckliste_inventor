import * as XLSX from 'xlsx';
import type {
  AggregatedBeistellteil,
  AggregatedFastener,
  AssemblyBeistellGroup,
  LieferabstimmungSupplierGroup,
  PdfExportOptions,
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
  getBeistellteilNote,
  getBuyerById,
  getCategoryById,
  getExpandedIdsForDepth,
  getItemBuyerId,
  getItemCategoryId,
} from './bomParser';
import type { PdfExportContext } from './pdfExporter';

/**
 * Creates a valid, unique Excel sheet name (max 31 chars, no []:*?/\ characters).
 */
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

/**
 * Auto-sizes worksheet columns based on content length and sets AutoFilter on the header row.
 */
function finalizeDataSheet(
  rows: (string | number | null | undefined)[][],
  headerRowIndex: number,
  options?: { maxColWidth?: number; sumColIndex?: number; sumLabelColIndex?: number }
): XLSX.WorkSheet {
  const ws = XLSX.utils.aoa_to_sheet(rows);

  const colCount = rows.reduce((m, r) => Math.max(m, r.length), 0);
  const maxW = options?.maxColWidth ?? 54;
  const cols: XLSX.ColInfo[] = [];

  for (let c = 0; c < colCount; c++) {
    let widest = 8;
    for (let r = 0; r < rows.length; r++) {
      const cellVal = rows[r]?.[c];
      if (cellVal === null || cellVal === undefined) continue;
      const lines = String(cellVal).split('\n');
      for (const line of lines) {
        if (line.length > widest) widest = line.length;
      }
    }
    cols.push({ wch: Math.min(maxW, Math.max(8, widest + 3)) });
  }
  ws['!cols'] = cols;

  const dataRowCount = rows.length - headerRowIndex - 1;
  if (dataRowCount > 0 && colCount > 0) {
    const startRef = XLSX.utils.encode_cell({ r: headerRowIndex, c: 0 });
    const endRef = XLSX.utils.encode_cell({ r: rows.length - 1, c: colCount - 1 });
    ws['!autofilter'] = { ref: `${startRef}:${endRef}` };

    // Optional native Excel SUM formula row below the data
    if (options?.sumColIndex !== undefined) {
      const sumRowIdx = rows.length;
      const colLetter = XLSX.utils.encode_col(options.sumColIndex);
      const firstDataRowExcel = headerRowIndex + 2; // 1-based
      const lastDataRowExcel = rows.length; // 1-based
      const labelCol = options.sumLabelColIndex ?? Math.max(0, options.sumColIndex - 1);

      const labelRef = XLSX.utils.encode_cell({ r: sumRowIdx, c: labelCol });
      const sumRef = XLSX.utils.encode_cell({ r: sumRowIdx, c: options.sumColIndex });
      ws[labelRef] = { t: 's', v: 'SUMME' };
      ws[sumRef] = {
        t: 'n',
        f: `SUM(${colLetter}${firstDataRowExcel}:${colLetter}${lastDataRowExcel})`,
      };

      const prevRange = XLSX.utils.decode_range(ws['!ref'] || `A1:${endRef}`);
      prevRange.e.r = sumRowIdx;
      ws['!ref'] = XLSX.utils.encode_range(prevRange);
    }
  }

  return ws;
}

export function generateSupplierExcel(
  options: PdfExportOptions,
  ctx: PdfExportContext
): string {
  const effectiveListSort = options.listSortMode ?? ctx.sortMode;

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

  const wb = XLSX.utils.book_new();
  const usedNames = new Set<string>();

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

  // --- SHEET 0: Übersicht / Deckblatt ---
  if (options.includeSummaryHeader) {
    const overviewRows: (string | number)[][] = [
      [
        isLieferabstimmungOnlyReport
          ? 'LIEFERABSTIMMUNG: EINZELTEILE GETRENNT NACH LIEFERANTEN'
          : isFastenerOnlyReport
            ? 'BEFESTIGUNGSMATERIAL - GESAMTÜBERSICHT'
            : 'LIEFERANTEN-ÜBERSICHT: BEISTELLTEILE & STÜCKLISTE',
      ],
      [],
      ['Projekt / Anlage', options.projectTitle || ctx.bom.fileName],
      ['Auftrags- / Projektnummer', options.orderNumber || '-'],
      ['Lieferant / Empfänger', options.supplierName || '-'],
      ['Bearbeiter', options.authorName || '-'],
      ['Datum', options.dateStr],
      ['Quelldatei', ctx.bom.fileName],
      ['DOC-Nummern', ctx.includeDoc ? 'Mitberücksichtigt' : 'Ausgeblendet (nur Artikelnummern)'],
    ];

    if (!isFastenerOnlyReport) {
      if (options.includeBuyerColumn || options.includeLieferabstimmung) {
        overviewRows.push(['Einkäufer-Filter', buyerFilterLabel]);
      }
      overviewRows.push(['Kategorien-Filter', categoryFilterLabel]);
    }
    if (options.includeByAssemblyBeistell) {
      overviewRows.push(['Baugruppen-Aufsummierung', summaryLevelLabel]);
    }
    if (options.includeFastenersList) {
      overviewRows.push(['Befestigungsmaterial-Umfang', fastenerScopeLabel]);
    }
    if (options.generalNote.trim()) {
      overviewRows.push(['Hinweis', options.generalNote.trim()]);
    }

    overviewRows.push([]);
    overviewRows.push(['KENNZAHLEN', 'Wert']);
    if (options.includeLieferabstimmung) {
      overviewRows.push(['Lieferanten / Einkäufer', lieferabstimmungGroups.length]);
      overviewRows.push([
        'Einzelartikel (Lieferabstimmung)',
        lieferabstimmungGroups.reduce((s, g) => s + g.uniquePartsCount, 0),
      ]);
      overviewRows.push([
        'Gesamtstückzahl (Lieferabstimmung)',
        lieferabstimmungGroups.reduce((s, g) => s + g.totalPieces, 0),
      ]);
    } else if (isFastenerOnlyReport) {
      overviewRows.push(['Befestigungsartikel (eindeutig)', fasteners.length]);
      overviewRows.push([
        'Gesamtstückzahl Befestigungsmaterial',
        fasteners.reduce((s, f) => s + f.totalAnzahl, 0),
      ]);
    } else {
      overviewRows.push(['Beistell-Artikel (eindeutig)', aggregated.length]);
      overviewRows.push([
        'Gesamtstückzahl Beistellteile',
        aggregated.reduce((s, a) => s + a.totalAnzahl, 0),
      ]);
      overviewRows.push(['Betroffene Baugruppen', byAssembly.length]);
    }

    if (options.includeLieferabstimmung && lieferabstimmungGroups.length > 0) {
      overviewRows.push([]);
      overviewRows.push([
        'LIEFERANTEN-ÜBERBLICK',
        'Zuständigkeit',
        'Enthaltene Kategorien',
        'Einzelartikel',
        'Gesamt Stk',
      ]);
      for (const g of lieferabstimmungGroups) {
        overviewRows.push([
          g.buyerName,
          g.buyerDescription || '-',
          g.categorySummary.map((c) => `${c.categoryName} (${c.count})`).join(', '),
          g.uniquePartsCount,
          g.totalPieces,
        ]);
      }
    }

    const wsOverview = XLSX.utils.aoa_to_sheet(overviewRows);
    wsOverview['!cols'] = [
      { wch: 36 },
      { wch: 46 },
      { wch: 46 },
      { wch: 16 },
      { wch: 16 },
    ];
    XLSX.utils.book_append_sheet(wb, wsOverview, makeUniqueSheetName('Übersicht', usedNames));
  }

  // --- SHEET(S): Lieferabstimmung (Gesamt + 1 Blatt pro Lieferant) ---
  if (options.includeLieferabstimmung) {
    const showLoc = options.includeInstallationLocation;
    // Combined overview sheet with Supplier column for easy filtering
    const combinedHead = [
      'Lieferant / Einkäufer',
      'Kategorie',
      'Bauteilnummer',
      'Bezeichnung 1',
      'Bezeichnung 2 / Maße',
      'Beschreibung / Norm',
      'Gesamtmenge',
    ];
    if (showLoc) combinedHead.push('Verbaut in (Position & Menge)');
    combinedHead.push('Hinweis');
    const combinedRows: (string | number)[][] = [combinedHead];

    for (const group of lieferabstimmungGroups) {
      for (const it of group.items) {
        const cat = getCategoryById(ctx.beistellConfig, it.categoryId);
        const bez1Label = it.isAssembly
          ? `${it.bezeichnung1 || '-'} [Komplett-BG]`
          : it.bezeichnung1 || '-';
        const row: (string | number)[] = [
          group.buyerName,
          cat ? cat.name : 'Ohne Kategorie',
          it.bauteilnummer || '-',
          bez1Label,
          it.bezeichnung2 || '',
          it.beschreibung || '',
          it.totalAnzahl,
        ];
        if (showLoc) {
          row.push(
            it.usages
              .map((u) => `Pos ${u.item.objekt} (${u.totalAnzahl} Stk): ${u.parentLabel}`)
              .join('\n')
          );
        }
        row.push(it.note || '');
        combinedRows.push(row);
      }
    }

    const wsCombined = finalizeDataSheet(combinedRows, 0, {
      sumColIndex: 6,
      sumLabelColIndex: 5,
    });
    XLSX.utils.book_append_sheet(
      wb,
      wsCombined,
      makeUniqueSheetName('Lieferabstimmung_Gesamt', usedNames)
    );

    // Separate sheet per supplier so each supplier can receive/edit their exact own tab
    lieferabstimmungGroups.forEach((group, gIdx) => {
      const head = [
        'Pos.',
        'Kategorie',
        'Bauteilnummer',
        'Bezeichnung 1',
        'Bezeichnung 2 / Maße',
        'Beschreibung / Norm',
        'Gesamtmenge',
      ];
      if (showLoc) head.push('Verbaut in (Position & Menge)');
      head.push('Hinweis');
      const rows: (string | number)[][] = [head];
      group.items.forEach((it, idx) => {
        const cat = getCategoryById(ctx.beistellConfig, it.categoryId);
        const bez1Label = it.isAssembly
          ? `${it.bezeichnung1 || '-'} [Komplett-BG]`
          : it.bezeichnung1 || '-';
        const row: (string | number)[] = [
          idx + 1,
          cat ? cat.name : 'Ohne Kategorie',
          it.bauteilnummer || '-',
          bez1Label,
          it.bezeichnung2 || '',
          it.beschreibung || '',
          it.totalAnzahl,
        ];
        if (showLoc) {
          row.push(
            it.usages
              .map((u) => `Pos ${u.item.objekt} (${u.totalAnzahl} Stk): ${u.parentLabel}`)
              .join('\n')
          );
        }
        row.push(it.note || '');
        rows.push(row);
      });

      const wsSup = finalizeDataSheet(rows, 0, {
        sumColIndex: 6,
        sumLabelColIndex: 5,
      });
      XLSX.utils.book_append_sheet(
        wb,
        wsSup,
        makeUniqueSheetName(`L${gIdx + 1}_${group.buyerName}`, usedNames)
      );
    });
  }

  // --- SHEET: Beistellteile – Gesamtübersicht ---
  if (options.includeAggregatedBeistell) {
    const showBuyer = options.includeBuyerColumn;
    const showLoc = options.includeInstallationLocation;

    const head = [
      'Pos.',
      'Bauteilnummer',
      'Bezeichnung 1',
      'Typ',
      'Bezeichnung 2 / Maße',
      'Beschreibung',
    ];
    if (showBuyer) head.push('Einkäufer');
    head.push('Kategorie');
    const qtyColIdx = head.length;
    head.push('Gesamtmenge');
    if (showLoc) head.push('Verbaut in (Position & Menge)');
    head.push('Hinweis');

    const rows: (string | number)[][] = [head];
    aggregated.forEach((agg, idx) => {
      const buyer = getBuyerById(ctx.beistellConfig, agg.buyerId);
      const cat = getCategoryById(ctx.beistellConfig, agg.categoryId);

      const row: (string | number)[] = [
        idx + 1,
        agg.bauteilnummer || '-',
        agg.bezeichnung1 || '-',
        agg.isAssembly ? 'Komplett-Baugruppe' : 'Einzelteil',
        agg.bezeichnung2 || '',
        agg.beschreibung || '',
      ];
      if (showBuyer) row.push(buyer ? buyer.name : '-');
      row.push(cat ? cat.name : '-');
      row.push(agg.totalAnzahl);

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
        row.push(usageLines.join('\n'));
      }
      row.push(agg.note || '');
      rows.push(row);
    });

    const wsAgg = finalizeDataSheet(rows, 0, {
      sumColIndex: qtyColIdx,
      sumLabelColIndex: qtyColIdx - 1,
    });
    XLSX.utils.book_append_sheet(
      wb,
      wsAgg,
      makeUniqueSheetName('Beistellteile_Gesamt', usedNames)
    );
  }

  // --- SHEET: Beistellteile – Nach Baugruppen ---
  if (options.includeByAssemblyBeistell) {
    const showBuyer = options.includeBuyerColumn;
    const showLoc = options.includeInstallationLocation;
    const isRolledUp = options.byAssemblySummaryLevel > 0;

    const head = [
      'BG Objekt',
      'BG Bauteilnr.',
      'BG Bezeichnung',
      'BG Menge',
      isRolledUp ? 'Artikel-Pos.' : 'Objekt',
      'Bauteilnummer',
      'Bezeichnung 1',
      'Bezeichnung 2 / Maße',
      'Beschreibung',
    ];
    if (showBuyer) head.push('Einkäufer');
    head.push('Kategorie');
    if (showLoc) head.push('Einbauort innerhalb BG');
    head.push('Menge / BG');
    const qtyTotalColIdx = head.length;
    head.push('Gesamtmenge');
    head.push('Hinweis');

    const rows: (string | number)[][] = [head];
    for (const group of byAssembly) {
      group.entries.forEach((entry, eIdx) => {
        const buyer = getBuyerById(ctx.beistellConfig, entry.buyerId);
        const cat = getCategoryById(ctx.beistellConfig, entry.categoryId);

        const row: (string | number)[] = [
          group.assemblyItem.objekt,
          group.assemblyItem.bauteilnummer || '-',
          `${group.assemblyItem.bezeichnung1}${group.assemblyItem.bezeichnung2 ? ' - ' + group.assemblyItem.bezeichnung2 : ''}`,
          group.assemblyItem.totalAnzahl,
          isRolledUp ? eIdx + 1 : entry.item.objekt,
          entry.item.bauteilnummer || '-',
          `${entry.item.bezeichnung1}${entry.isCompleteAssembly ? ' [Komplett-BG]' : ''}`,
          entry.item.bezeichnung2 || '',
          entry.item.beschreibung || '',
        ];
        if (showBuyer) row.push(buyer ? buyer.name : '-');
        row.push(cat ? cat.name : '-');
        if (showLoc) row.push(entry.relativePath);
        row.push(entry.anzahlPerAssembly, entry.totalAnzahl, entry.note || '');
        rows.push(row);
      });
    }

    const wsByAsm = finalizeDataSheet(rows, 0, {
      sumColIndex: qtyTotalColIdx,
      sumLabelColIndex: qtyTotalColIdx - 1,
    });
    XLSX.utils.book_append_sheet(
      wb,
      wsByAsm,
      makeUniqueSheetName('Beistellteile_Baugruppen', usedNames)
    );
  }

  // --- SHEET: Befestigungsmaterial ---
  if (options.includeFastenersList) {
    const showLoc = options.includeInstallationLocation;
    const head = [
      'Pos.',
      'Bauteilnummer',
      'Bezeichnung 1',
      'Bezeichnung 2 / Maße',
      'Beschreibung / Norm',
      'Gesamtmenge',
      'Davon in Beistell-BG',
      'Davon außerhalb BG',
    ];
    if (showLoc) head.push('Verbauorte (Position & Menge)');

    const rows: (string | number)[][] = [head];
    fasteners.forEach((f, idx) => {
      const row: (string | number)[] = [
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
        row.push(usageLines);
      }
      rows.push(row);
    });

    const wsFast = finalizeDataSheet(rows, 0, {
      sumColIndex: 5,
      sumLabelColIndex: 4,
    });
    XLSX.utils.book_append_sheet(
      wb,
      wsFast,
      makeUniqueSheetName('Befestigungsmaterial', usedNames)
    );
  }

  // --- SHEET: Gesamtstückliste (immer nach Nummerierung sortiert) ---
  if (options.includeFullBomHighlighted) {
    const evalRes = evaluateFilterVisibility(
      ctx.bom,
      ctx.includeDoc,
      options.fullBomRespectCurrentFilters ? ctx.savedFilters : [],
      options.fullBomRespectCurrentFilters ? ctx.quickSearch : '',
      options.fullBomRespectCurrentFilters ? ctx.onlyBeistellteile : false,
      ctx.beistellConfig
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
    const head = [
      'Objekt',
      'Ebene',
      'Bauteilnummer',
      'Anzahl',
      'Gesamt',
      'Bezeichnung 1',
      'Bezeichnung 2 / Maße',
      'Beschreibung',
      'Beistellteil-Status',
    ];
    if (showBuyer) head.push('Einkäufer');
    head.push('Kategorie', 'Hinweis');

    const rows: (string | number)[][] = [head];
    for (const r of flatRows) {
      const isB = r.isBeistellteil;
      const buyer =
        isB && showBuyer
          ? getBuyerById(ctx.beistellConfig, getItemBuyerId(r.item, ctx.beistellConfig))
          : null;
      const cat = isB
        ? getCategoryById(ctx.beistellConfig, getItemCategoryId(r.item, ctx.beistellConfig))
        : null;

      const status = isB
        ? r.hasVisibleChildren
          ? 'BEISTELL-BG'
          : 'BEISTELLTEIL'
        : r.coveredByBeistellAncestor
          ? `in BG ${r.coveredByBeistellAncestor.objekt}`
          : r.hasBeistellteilDescendant
            ? 'enthält Beistellteil'
            : '';

      const indent = r.item.depth > 1 ? '  '.repeat(r.item.depth - 1) : '';
      const row: (string | number)[] = [
        `${indent}${r.item.objekt}`,
        r.item.depth,
        r.item.bauteilnummer || '-',
        r.item.anzahl,
        r.item.totalAnzahl,
        r.item.bezeichnung1 || '',
        r.item.bezeichnung2 || '',
        r.item.beschreibung || '',
        status,
      ];
      if (showBuyer) row.push(buyer ? buyer.name : '');
      row.push(cat ? cat.name : '', isB ? getBeistellteilNote(r.item, ctx.beistellConfig) : '');
      rows.push(row);
    }

    const wsBom = finalizeDataSheet(rows, 0);
    XLSX.utils.book_append_sheet(
      wb,
      wsBom,
      makeUniqueSheetName('Gesamtstückliste', usedNames)
    );
  }

  const safeFileBase = (options.projectTitle || ctx.bom.fileName)
    .replace(/\.xlsx?$/i, '')
    .replace(/[^a-zA-Z0-9äöüÄÖÜß_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 80);

  const suffix = isLieferabstimmungOnlyReport
    ? '_Lieferabstimmung_nach_Lieferanten.xlsx'
    : isFastenerOnlyReport
      ? '_Befestigungsmaterial_Schraubenliste.xlsx'
      : !options.includeBuyerColumn
        ? '_Bandhersteller_Beistellteile.xlsx'
        : '_Beistellteile_Lieferantenuebersicht.xlsx';

  const fileName = `${safeFileBase}${suffix}`;
  XLSX.writeFile(wb, fileName);
  return fileName;
}
