export interface BomItem {
  id: string;
  objekt: string;
  pathSegments: number[];
  depth: number;
  parentId: string | null;
  topLevelId: string;
  bauteilnummer: string;
  anzahl: number;
  anzahlRaw: string;
  totalAnzahl: number;
  bezeichnung1: string;
  bezeichnung2: string;
  beschreibung: string;
  extraColumns: Record<string, string>;
  isDoc: boolean;
  hasArtikelnummer: boolean;
  childrenIds: string[];
  ancestorPathIds: string[];
  ancestorPathLabels: string[];
  searchText: string;
  rowIndex: number;
}

export interface ParsedBom {
  fileName: string;
  sheetName: string;
  items: BomItem[];
  byId: Record<string, BomItem>;
  rootIds: string[];
  maxDepth: number;
  extraHeaders: string[];
  stats: {
    totalRows: number;
    docRows: number;
    artikelRows: number;
    emptyPartNumberRows: number;
    uniquePartNumbers: number;
    topLevelCount: number;
  };
}

export type SortMode = 'numbering' | 'alpha_asc' | 'alpha_desc' | 'partnumber_asc';

export type FilterRuleMode = 'exclude_unchecked' | 'include_only_checked';

export type FilterGroupMode = 'by_part' | 'by_position';

export interface SavedFilter {
  id: string;
  name: string;
  searchQuery: string;
  groupMode: FilterGroupMode;
  mode: FilterRuleMode;
  enabled: boolean;
  matchedKeys: string[];
  checkedKeys: string[];
  createdAt: number;
}

export interface BeistellteilConfig {
  /** Part numbers marked as Beistellteil across all occurrences */
  suppliedPartNumbers: string[];
  /** Specific item IDs (Objekt) marked individually */
  suppliedPositions: string[];
  /** Specific item IDs excluded even when their Bauteilnummer is in suppliedPartNumbers */
  excludedPositions: string[];
  /** Optional supplier notes keyed by Bauteilnummer or item ID */
  notes: Record<string, string>;
}

export type ActiveViewTab = 'bom' | 'beistell_aggregated' | 'beistell_by_assembly';

export interface AggregatedBeistellteil {
  key: string;
  bauteilnummer: string;
  bezeichnung1: string;
  bezeichnung2: string;
  beschreibung: string;
  isDoc: boolean;
  isAssembly: boolean;
  totalAnzahl: number;
  occurrencesCount: number;
  note: string;
  usages: {
    item: BomItem;
    parentLabel: string;
    topLevelLabel: string;
    fullPath: string;
    anzahlPerParent: number;
    totalAnzahl: number;
  }[];
  /** Occurrences of this same part that are already covered inside a supplied parent assembly (excluded from totalAnzahl) */
  subsumedUsages: {
    item: BomItem;
    coveredByAncestor: BomItem;
    totalAnzahl: number;
  }[];
  subsumedTotalAnzahl: number;
}

export interface AssemblyBeistellGroup {
  assemblyItem: BomItem;
  entries: {
    item: BomItem;
    isCompleteAssembly: boolean;
    directParentLabel: string;
    relativePath: string;
    anzahlPerParent: number;
    totalAnzahl: number;
    note: string;
  }[];
  totalPieces: number;
  uniquePartsCount: number;
}

export interface PdfExportOptions {
  projectTitle: string;
  orderNumber: string;
  supplierName: string;
  authorName: string;
  dateStr: string;
  generalNote: string;
  includeSummaryHeader: boolean;
  includeAggregatedBeistell: boolean;
  includeByAssemblyBeistell: boolean;
  includeFullBomHighlighted: boolean;
  fullBomRespectCurrentFilters: boolean;
  fullBomRespectCurrentDepth: boolean;
  orientation: 'landscape' | 'portrait';
}
