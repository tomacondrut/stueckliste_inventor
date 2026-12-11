import { jsPDF } from 'jspdf';
import autoTable, { type UserOptions } from 'jspdf-autotable';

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
import type {
  AggregatedBeistellteil,
  AggregatedFastener,
  AssemblyBeistellGroup,
  BeistellteilConfig,
  FastenerConfig,
  ParsedBom,
  PdfExportOptions,
  SavedFilter,
  SortMode,
} from '../types/bom';
import {
  buildAggregatedBeistellteile,
  buildAggregatedFasteners,
  buildBeistellteileByAssembly,
  buildFlattenedTree,
  evaluateFilterVisibility,
  formatQty,
  getExpandedIdsForDepth,
} from './bomParser';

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

export interface PdfExportContext {
  bom: ParsedBom;
  beistellConfig: BeistellteilConfig;
  fastenerConfig: FastenerConfig;
  includeDoc: boolean;
  savedFilters: SavedFilter[];
  quickSearch: string;
  onlyBeistellteile: boolean;
  sortMode: SortMode;
  currentDepthSlider: number;
  expandedIds: Set<string>;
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

  const aggregated: AggregatedBeistellteil[] = buildAggregatedBeistellteile(
    ctx.bom,
    ctx.beistellConfig,
    ctx.includeDoc,
    ctx.sortMode
  );
  const byAssembly: AssemblyBeistellGroup[] = buildBeistellteileByAssembly(
    ctx.bom,
    ctx.beistellConfig,
    ctx.includeDoc,
    ctx.sortMode
  );
  const fasteners: AggregatedFastener[] = buildAggregatedFasteners(
    ctx.bom,
    ctx.fastenerConfig,
    ctx.beistellConfig,
    ctx.includeDoc,
    ctx.sortMode
  );

  const totalBeistellPieces = aggregated.reduce((acc, a) => acc + a.totalAnzahl, 0);
  const totalBeistellOccurrences = aggregated.reduce((acc, a) => acc + a.occurrencesCount, 0);
  const totalFastenerPieces = fasteners.reduce((acc, f) => acc + f.totalAnzahl, 0);
  const isFastenerOnlyReport =
    options.includeFastenersList &&
    !options.includeAggregatedBeistell &&
    !options.includeByAssemblyBeistell &&
    !options.includeFullBomHighlighted;

  const fastenerScopeLabel =
    ctx.fastenerConfig.scopeMode === 'all'
      ? 'Alle Positionen (Gesamtsumme ohne Abzug, inkl. Beistell-BG)'
      : ctx.fastenerConfig.scopeMode === 'inside_beistell_bg'
        ? 'Nur innerhalb markierter Beistell-Baugruppen (Vormontage)'
        : 'Nur außerhalb markierter Beistell-Baugruppen';

  // Palette
  const primaryDark: [number, number, number] = [15, 23, 42]; // Slate 900
  const accentBlue: [number, number, number] = [29, 78, 216]; // Blue 700
  const amberBg: [number, number, number] = [254, 243, 199]; // Amber 100
  const amberText: [number, number, number] = [146, 64, 14]; // Amber 800
  const amberBorder: [number, number, number] = [217, 119, 6]; // Amber 600
  const slateMuted: [number, number, number] = [100, 116, 139];
  const borderLight: [number, number, number] = [226, 232, 240];
  const bgSubtle: [number, number, number] = [248, 250, 252];

  let cursorY = 12;

  // --- Top Header Banner ---
  doc.setFillColor(...primaryDark);
  doc.rect(marginX, cursorY, contentWidth, 22, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text(
    sanitizePdfText(
      isFastenerOnlyReport
        ? 'BEFESTIGUNGSMATERIAL - GESAMTÜBERSICHT (SCHRAUBENLISTE)'
        : 'LIEFERANTEN-ÜBERSICHT: BEISTELLTEILE & STÜCKLISTE'
    ),
    marginX + 5,
    cursorY + 9
  );

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(203, 213, 225);
  doc.text(
    sanitizePdfText(options.projectTitle || ctx.bom.fileName),
    marginX + 5,
    cursorY + 16.5
  );

  doc.setFontSize(8.5);
  doc.setTextColor(226, 232, 240);
  const rightMeta = sanitizePdfText(`Datum: ${options.dateStr}`);
  doc.text(rightMeta, pageWidth - marginX - 5, cursorY + 9, { align: 'right' });
  if (options.orderNumber) {
    doc.text(
      sanitizePdfText(`Auftrag / Ref.: ${options.orderNumber}`),
      pageWidth - marginX - 5,
      cursorY + 16.5,
      { align: 'right' }
    );
  }

  cursorY += 26;

  // --- Metadata & Summary Box ---
  if (options.includeSummaryHeader) {
    const metaItems: [string, string][] = [];
    if (options.supplierName) metaItems.push(['Lieferant:', options.supplierName]);
    if (options.authorName) metaItems.push(['Bearbeiter:', options.authorName]);
    metaItems.push(['Quelldatei:', ctx.bom.fileName]);
    metaItems.push([
      'DOC-Nummern:',
      ctx.includeDoc ? 'Mitberücksichtigt' : 'Ausgeblendet (nur Artikelnummern)',
    ]);

    const activeFilterNames = ctx.savedFilters
      .filter((f) => f.enabled)
      .map((f) => f.name);
    if (activeFilterNames.length > 0) {
      metaItems.push(['Aktive Filter:', activeFilterNames.join(', ')]);
    }

    doc.setFillColor(...bgSubtle);
    doc.setDrawColor(...borderLight);
    doc.setLineWidth(0.3);
    const metaHeight = Math.ceil(metaItems.length / 2) * 6 + 6;
    doc.roundedRect(marginX, cursorY, contentWidth, metaHeight, 1.5, 1.5, 'FD');

    const colHalf = contentWidth / 2;
    doc.setFontSize(8.5);
    metaItems.forEach(([label, value], idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const x = marginX + 4 + col * colHalf;
      const y = cursorY + 5.5 + row * 6;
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

    // KPI Cards (4 boxes)
    const kpis = isFastenerOnlyReport
      ? [
          { label: 'Befestigungsartikel (eindeutig)', value: String(fasteners.length) },
          {
            label: 'Einbaupositionen gesamt',
            value: String(fasteners.reduce((s, f) => s + f.occurrencesCount, 0)),
          },
          { label: 'Gesamtstückzahl Befestigung', value: formatQty(totalFastenerPieces) },
          {
            label: 'Filter-Begriffe aktiv',
            value: String(ctx.fastenerConfig.keywords.length),
          },
        ]
      : [
          { label: 'Beistell-Artikel (eindeutig)', value: String(aggregated.length) },
          { label: 'Beistell-Positionen', value: String(totalBeistellOccurrences) },
          { label: 'Gesamtstückzahl Beistellung', value: formatQty(totalBeistellPieces) },
          { label: 'Betroffene Hauptbaugruppen', value: String(byAssembly.length) },
        ];
    const cardGap = 3;
    const cardW = (contentWidth - cardGap * 3) / 4;
    const cardH = 15;
    const kpiFill: [number, number, number] = isFastenerOnlyReport ? [240, 253, 250] : amberBg;
    const kpiStroke: [number, number, number] = isFastenerOnlyReport ? [13, 148, 136] : amberBorder;
    const kpiValColor: [number, number, number] = isFastenerOnlyReport ? [17, 94, 89] : amberText;
    const kpiLblColor: [number, number, number] = isFastenerOnlyReport ? [15, 118, 110] : [120, 53, 15];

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
      doc.setFillColor(239, 246, 255);
      doc.setDrawColor(191, 219, 254);
      const noteLines = doc.splitTextToSize(
        sanitizePdfText(`Hinweis: ${options.generalNote.trim()}`),
        contentWidth - 8
      );
      const noteH = noteLines.length * 4.5 + 5;
      doc.roundedRect(marginX, cursorY, contentWidth, noteH, 1.5, 1.5, 'FD');
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(30, 58, 138);
      doc.text(noteLines, marginX + 4, cursorY + 5);
      cursorY += noteH + 5;
    }
  }

  let sectionCounter = 0;

  const drawSectionHeading = (title: string, subtitle?: string) => {
    sectionCounter += 1;
    if (cursorY > pageHeight - 36) {
      doc.addPage();
      cursorY = 14;
    }
    doc.setFillColor(...accentBlue);
    doc.rect(marginX, cursorY, 2.2, subtitle ? 10 : 6.5, 'F');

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

  // --- SECTION: Aggregated Beistellteile ---
  if (options.includeAggregatedBeistell) {
    drawSectionHeading(
      'Beistellteile - Gesamtübersicht (summiert über alle Baugruppen)',
      'Alle separat gelieferten Beistellteile inkl. Verbauorten. Unterteile kompletter Beistell-Baugruppen sind nicht doppelt gezählt.'
    );

    if (aggregated.length === 0) {
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(9);
      doc.setTextColor(...slateMuted);
      doc.text('Keine Beistellteile definiert.', marginX + 4, cursorY + 3);
      cursorY += 10;
    } else {
      const hasAnyNote = aggregated.some((a) => a.note.trim().length > 0);
      const head = hasAnyNote
        ? [['#', 'Bauteilnr.', 'Bezeichnung 1', 'Bezeichnung 2 / Maße', 'Beschreibung', 'Gesamt', 'Verbaut in (Position & Menge)', 'Hinweis']]
        : [['#', 'Bauteilnr.', 'Bezeichnung 1', 'Bezeichnung 2 / Maße', 'Beschreibung', 'Gesamt', 'Verbaut in (Position & Menge)']];

      const body = aggregated.map((agg, idx) => {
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
          usageLinesList.push(
            `[Nicht doppelt gezählt - bereits in Beistell-BG: ${subStr}]`
          );
        }
        const bez1Label = agg.isAssembly
          ? `${agg.bezeichnung1 || '-'} [Komplett-BG]`
          : agg.bezeichnung1 || '-';
        const row = [
          String(idx + 1),
          sanitizePdfText(agg.bauteilnummer || '-'),
          sanitizePdfText(bez1Label),
          sanitizePdfText(agg.bezeichnung2 || ''),
          sanitizePdfText(agg.beschreibung || ''),
          formatQty(agg.totalAnzahl),
          sanitizePdfText(usageLinesList.join('\n')),
        ];
        if (hasAnyNote) row.push(sanitizePdfText(agg.note || ''));
        return row;
      });

      runAutoTable(doc, {
        startY: cursorY,
        margin: { left: marginX, right: marginX, bottom: 14 },
        head,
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
          fillColor: primaryDark,
          textColor: [255, 255, 255],
          fontStyle: 'bold',
          fontSize: 8,
        },
        alternateRowStyles: {
          fillColor: [255, 251, 235],
        },
        columnStyles: {
          0: { cellWidth: 13, halign: 'center', cellPadding: { top: 2, bottom: 2, left: 1.2, right: 1.2 } },
          1: { cellWidth: 23, fontStyle: 'bold' },
          5: { cellWidth: 19, halign: 'right', fontStyle: 'bold', textColor: amberText },
          6: { cellWidth: options.orientation === 'landscape' ? 78 : 48, fontSize: 7.2 },
        },
      });

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      cursorY = ((doc as any).lastAutoTable?.finalY ?? cursorY) + 8;
    }
  }

  // --- SECTION: Beistellteile by Assembly ---
  if (options.includeByAssemblyBeistell) {
    if (options.includeAggregatedBeistell && cursorY > pageHeight - 55) {
      doc.addPage();
      cursorY = 14;
    }
    drawSectionHeading(
      'Beistellteile - Verbauorte nach Hauptbaugruppen (separat)',
      'Aufschlüsselung der mitgelieferten Teile je Hauptbaugruppe für die Montage-Zuordnung.'
    );

    if (byAssembly.length === 0) {
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(9);
      doc.setTextColor(...slateMuted);
      doc.text('Keine Beistellteile definiert.', marginX + 4, cursorY + 3);
      cursorY += 10;
    } else {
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
        doc.setFontSize(8.8);
        doc.setTextColor(...primaryDark);
        const asmTitle = sanitizePdfText(
          `BG ${group.assemblyItem.objekt} | ${group.assemblyItem.bauteilnummer || '-'} | ${group.assemblyItem.bezeichnung1} ${group.assemblyItem.bezeichnung2 ? `(${group.assemblyItem.bezeichnung2})` : ''}`
        );
        doc.text(asmTitle, marginX + 3, cursorY + 5);

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8);
        doc.setTextColor(...amberText);
        doc.text(
          sanitizePdfText(
            `BG-Menge: ${formatQty(group.assemblyItem.anzahl)} | ${group.entries.length} Pos. | ${formatQty(group.totalPieces)} Stk Beistellung`
          ),
          pageWidth - marginX - 3,
          cursorY + 5,
          { align: 'right' }
        );
        cursorY += 8.5;

        const body = group.entries.map((entry) => [
          sanitizePdfText(entry.item.objekt),
          sanitizePdfText(entry.item.bauteilnummer || '-'),
          sanitizePdfText(
            `${entry.item.bezeichnung1}${entry.isCompleteAssembly ? ' [Komplett-BG]' : ''}${entry.item.bezeichnung2 ? ' - ' + entry.item.bezeichnung2 : ''}`
          ),
          sanitizePdfText(entry.item.beschreibung || ''),
          sanitizePdfText(entry.relativePath),
          formatQty(entry.anzahlPerParent),
          formatQty(entry.totalAnzahl),
        ]);

        runAutoTable(doc, {
          startY: cursorY,
          margin: { left: marginX, right: marginX, bottom: 14 },
          head: [['Objekt', 'Bauteilnr.', 'Bezeichnung / Maße', 'Beschreibung', 'Einbauort innerhalb BG', 'Menge/BG', 'Gesamt']],
          body,
          theme: 'grid',
          styles: {
            font: 'helvetica',
            fontSize: 7.6,
            cellPadding: 1.8,
            textColor: primaryDark,
            lineColor: borderLight,
            lineWidth: 0.2,
          },
          headStyles: {
            fillColor: [51, 65, 85],
            textColor: [255, 255, 255],
            fontStyle: 'bold',
            fontSize: 7.6,
          },
          columnStyles: {
            0: { cellWidth: 26, fontStyle: 'bold' },
            1: { cellWidth: 23, fontStyle: 'bold' },
            5: { cellWidth: 18, halign: 'right' },
            6: { cellWidth: 18, halign: 'right', fontStyle: 'bold', textColor: amberText },
          },
        });

        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        cursorY = ((doc as any).lastAutoTable?.finalY ?? cursorY) + 5;
      }
    }
  }

  // --- SECTION: Fasteners (Befestigungsmaterial) ---
  if (options.includeFastenersList) {
    if ((options.includeAggregatedBeistell || options.includeByAssemblyBeistell) && cursorY > pageHeight - 55) {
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
      doc.text('Keine Befestigungsteile im gewählten Umfang vorhanden.', marginX + 4, cursorY + 3);
      cursorY += 10;
    } else {
      const tealText: [number, number, number] = [17, 94, 89];
      const body = fasteners.map((f, idx) => {
        const usageLines = f.usages
          .map(
            (u) =>
              `Pos ${u.item.objekt} (${formatQty(u.totalAnzahl)} Stk${u.coveredByBeistellBg ? ', in BG ' + u.coveredByBeistellBg.objekt : ''}): ${u.parentLabel}`
          )
          .join('\n');
        return [
          String(idx + 1),
          sanitizePdfText(f.bauteilnummer || '-'),
          sanitizePdfText(f.bezeichnung1 || '-'),
          sanitizePdfText(f.bezeichnung2 || ''),
          sanitizePdfText(f.beschreibung || ''),
          formatQty(f.totalAnzahl),
          sanitizePdfText(usageLines),
        ];
      });

      runAutoTable(doc, {
        startY: cursorY,
        margin: { left: marginX, right: marginX, bottom: 14 },
        head: [['Pos.', 'Bauteilnr.', 'Bezeichnung 1', 'Bezeichnung 2 / Maße', 'Beschreibung / Norm', 'Gesamt', 'Verbauorte (Position & Menge)']],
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
          fillColor: [15, 118, 110],
          textColor: [255, 255, 255],
          fontStyle: 'bold',
          fontSize: 8,
        },
        alternateRowStyles: {
          fillColor: [240, 253, 250],
        },
        columnStyles: {
          0: { cellWidth: 13, halign: 'center', cellPadding: { top: 2, bottom: 2, left: 1.2, right: 1.2 } },
          1: { cellWidth: 23, fontStyle: 'bold' },
          5: { cellWidth: 19, halign: 'right', fontStyle: 'bold', textColor: tealText },
          6: { cellWidth: options.orientation === 'landscape' ? 78 : 48, fontSize: 7.1 },
        },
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
      ctx.beistellConfig
    );

    const effectiveExpanded = options.fullBomRespectCurrentDepth
      ? getExpandedIdsForDepth(ctx.bom, ctx.currentDepthSlider)
      : getExpandedIdsForDepth(ctx.bom, ctx.bom.maxDepth);

    const flatRows = buildFlattenedTree(
      ctx.bom,
      evalRes.visibleIds,
      evalRes.contextOnlyIds,
      effectiveExpanded,
      ctx.sortMode,
      ctx.beistellConfig,
      !options.fullBomRespectCurrentDepth
    );

    drawSectionHeading(
      'Gesamtstückliste (Beistellteile farblich markiert)',
      `Darstellung: ${flatRows.length} Positionen | Farblich markierte Zeilen (gelb/amber) werden von uns beigestellt.`
    );

    const beistellRowIndices = new Set<number>();
    const coveredByBgRowIndices = new Set<number>();
    const hasChildBeistellIndices = new Set<number>();

    const body = flatRows.map((row, idx) => {
      const isB = row.isBeistellteil;
      if (isB) beistellRowIndices.add(idx);
      else if (row.coveredByBeistellAncestor) coveredByBgRowIndices.add(idx);
      else if (row.hasBeistellteilDescendant) hasChildBeistellIndices.add(idx);

      const indent = row.item.depth > 1 ? '  '.repeat(row.item.depth - 1) + '|- ' : '';
      const statusLabel = isB
        ? row.hasVisibleChildren
          ? 'BEISTELL-BG'
          : 'BEISTELLTEIL'
        : row.coveredByBeistellAncestor
          ? `in BG ${row.coveredByBeistellAncestor.objekt}`
          : row.hasBeistellteilDescendant
            ? 'enthält BT'
            : '';
      return [
        sanitizePdfText(`${indent}${row.item.objekt}`),
        sanitizePdfText(row.item.bauteilnummer || '-'),
        formatQty(row.item.anzahl),
        formatQty(row.item.totalAnzahl),
        sanitizePdfText(row.item.bezeichnung1 || ''),
        sanitizePdfText(row.item.bezeichnung2 || ''),
        sanitizePdfText(row.item.beschreibung || ''),
        sanitizePdfText(statusLabel),
      ];
    });

    runAutoTable(doc, {
      startY: cursorY,
      margin: { left: marginX, right: marginX, bottom: 14 },
      head: [['Objekt', 'Bauteilnr.', 'Anz.', 'Ges.', 'Bezeichnung 1', 'Bezeichnung 2', 'Beschreibung', 'Status']],
      body,
      theme: 'grid',
      styles: {
        font: 'helvetica',
        fontSize: 7.2,
        cellPadding: 1.5,
        textColor: primaryDark,
        lineColor: borderLight,
        lineWidth: 0.15,
      },
      headStyles: {
        fillColor: primaryDark,
        textColor: [255, 255, 255],
        fontStyle: 'bold',
        fontSize: 7.4,
      },
      columnStyles: {
        0: { cellWidth: options.orientation === 'landscape' ? 44 : 34 },
        1: { cellWidth: 23 },
        2: { cellWidth: 14, halign: 'right' },
        3: { cellWidth: 15, halign: 'right' },
        7: { cellWidth: 23, halign: 'center' },
      },
      didParseCell: (data) => {
        if (data.section === 'body') {
          if (beistellRowIndices.has(data.row.index)) {
            data.cell.styles.fillColor = amberBg;
            data.cell.styles.textColor = [120, 53, 15];
            if (data.column.index === 0 || data.column.index === 1 || data.column.index === 7) {
              data.cell.styles.fontStyle = 'bold';
            }
          } else if (coveredByBgRowIndices.has(data.row.index)) {
            data.cell.styles.fillColor = [255, 251, 235];
            data.cell.styles.textColor = [120, 113, 108];
            if (data.column.index === 7) {
              data.cell.styles.fontStyle = 'italic';
              data.cell.styles.textColor = amberText;
            }
          } else if (hasChildBeistellIndices.has(data.row.index) && data.column.index === 7) {
            data.cell.styles.textColor = amberBorder;
            data.cell.styles.fontStyle = 'italic';
          }
        }
      },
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
        `${options.projectTitle || ctx.bom.fileName}${options.supplierName ? '  |  Lieferant: ' + options.supplierName : ''}`
      ),
      marginX,
      pageHeight - 5.8
    );
    doc.text(
      `Seite ${p} von ${totalPages}`,
      pageWidth - marginX,
      pageHeight - 5.8,
      { align: 'right' }
    );
  }

  const safeFileBase = (options.projectTitle || ctx.bom.fileName)
    .replace(/\.xlsx?$/i, '')
    .replace(/[^a-zA-Z0-9äöüÄÖÜß_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 80);
  const suffix = isFastenerOnlyReport
    ? '_Befestigungsmaterial_Schraubenliste.pdf'
    : '_Beistellteile_Lieferantenuebersicht.pdf';
  doc.save(`${safeFileBase}${suffix}`);
}
