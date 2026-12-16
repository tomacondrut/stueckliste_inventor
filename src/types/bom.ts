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
  /** Original imported quantity (before any Edit-Mode override); always preserved for one-click reset */
  originalAnzahl?: number;
  /** True when user overrode `anzahl` in Edit Mode */
  isQuantityModified?: boolean;
  /** True when user appended this position manually in Edit Mode */
  isManuallyAdded?: boolean;
  /**
   * Revision-aware removal status:
   * - 'active' (default): active BOM position
   * - 'strikethrough': removed in current revision (present in baseline) -> shown struck-through in Gesamtstückliste & exports, excluded from totals
   */
  removalStatus?: 'active' | 'strikethrough';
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

export type ConfigScope = 'current_file' | 'global';

export type SortMode =
  | 'numbering'
  | 'numbering_desc'
  | 'alpha_asc'
  | 'alpha_desc'
  | 'bez2_asc'
  | 'bez2_desc'
  | 'beschr_asc'
  | 'beschr_desc'
  | 'buyer_asc'
  | 'buyer_desc'
  | 'category_asc'
  | 'category_desc'
  | 'qty_desc'
  | 'qty_asc'
  | 'qty_bg_desc'
  | 'qty_bg_asc'
  | 'partnumber_asc'
  | 'partnumber_desc';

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

export interface Buyer {
  id: string;
  name: string;
  color: string;
  description?: string;
}

export interface Category {
  id: string;
  name: string;
  color: string;
  description?: string;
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
  /** Defined procurement buyers / responsibilities (Einkäufer / Lieferanten) */
  buyers: Buyer[];
  /** Mapping from Bauteilnummer or item ID -> Buyer.id */
  buyerAssignments: Record<string, string>;
  /** Defined part categories (Kategorien, e.g. Befestigungsmaterial, EMSR-Technik, Bandzubehör) */
  categories: Category[];
  /** Mapping from Bauteilnummer or item ID -> Category.id */
  categoryAssignments: Record<string, string>;
  /** Part numbers marked as Phantom assemblies (marked as Phantom on lists & printouts with contained parts noted; their children are counted individually) */
  phantomPartNumbers: string[];
  /** Optional toggle: allow double-counting of parts inside regular (non-phantom) Beistell-BGs (default false = disabled) */
  allowDoubleCounting?: boolean;
}

export interface AddedBomItemSpec {
  id: string;
  objekt: string;
  parentId: string | null;
  bauteilnummer: string;
  anzahl: number;
  originalAnzahl: number;
  bezeichnung1: string;
  bezeichnung2: string;
  beschreibung: string;
  extraColumns?: Record<string, string>;
}

export interface BomEdits {
  /** Quantity overrides keyed by item.id */
  quantityOverrides: Record<string, number>;
  /** Item IDs explicitly removed by the user (children inherit removal automatically) */
  removedItemIds: string[];
  /** Newly appended items (always appended at the end of root or of a parent assembly) */
  addedItems: AddedBomItemSpec[];
}

export interface LieferNumberingEntry {
  posNumber: number;
  partKey: string;
  /** False once this slot was removed in a finalized revision (number stays permanently reserved/skipped) */
  active?: boolean;
}

export interface SupplierLieferNumbering {
  nextPos: number;
  entries: LieferNumberingEntry[];
}

export type RevisionScheme = 'numeric' | 'alphabetic';

export interface CompactBomRow {
  o: string;
  bn: string;
  q: number;
  qr: string;
  b1: string;
  b2: string;
  d: string;
  ex?: Record<string, string>;
}

export interface RevisionSnapshot {
  fileName: string;
  sheetName: string;
  extraHeaders: string[];
  rows: CompactBomRow[];
  includeDoc: boolean;
  beistellConfig: BeistellteilConfig;
  fastenerConfig: FastenerConfig;
  bomEdits?: BomEdits;
}

export interface RevisionEntry {
  id: string;
  revision: string;
  createdAt: number;
  note: string;
  snapshot: RevisionSnapshot;
}

export interface RevisionState {
  released: boolean;
  scheme: RevisionScheme;
  currentRevision: string;
  compareBaselineId: string | null;
  history: RevisionEntry[];
  /** Stable per-supplier position numbering registry for Lieferabstimmung (keyed by buyerId or UNASSIGNED_BUYER_ID) */
  lieferNumbering?: Record<string, SupplierLieferNumbering>;
}

export interface PersistedExportMeta {
  orderNumber: string;
  authorName: string;
  supplierName: string;
  projectTitle: string;
}

export interface DiffSegment {
  text: string;
  changed: boolean;
}

export interface RowDiffInfo {
  status: 'unchanged' | 'added' | 'modified' | 'removed';
  rowChanged: boolean;
  /** True when the row was removed in the current revision and should be rendered struck-through in red */
  strikethrough?: boolean;
  /** Per-column diff info (same index as row cells) */
  cells: {
    changed: boolean;
    allChanged: boolean;
    segments: DiffSegment[];
  }[];
}

export type ActiveViewTab =
  | 'bom'
  | 'beistell_aggregated'
  | 'beistell_by_assembly'
  | 'fasteners';

export type FastenerScopeMode = 'all' | 'inside_beistell_bg' | 'outside_beistell_bg';

export interface FastenerConfig {
  /** Keywords matched against searchText (OR-combined), e.g. ['Schraube', 'Scheibe', 'Mutter', 'Bohrschraube'] */
  keywords: string[];
  /** Part group keys explicitly excluded (unchecked) by the user even if they match a keyword */
  excludedPartKeys: string[];
  /** Part group keys manually included by the user even if they don't match a keyword */
  extraIncludedPartKeys: string[];
  /** Which occurrences to count: all (no deductions), only inside Beistell-BG, or only outside */
  scopeMode: FastenerScopeMode;
}

export interface AggregatedFastener {
  key: string;
  bauteilnummer: string;
  bezeichnung1: string;
  bezeichnung2: string;
  beschreibung: string;
  isDoc: boolean;
  totalAnzahl: number;
  occurrencesCount: number;
  inBeistellBgCount: number;
  inBeistellBgAnzahl: number;
  outsideBeistellBgAnzahl: number;
  note: string;
  usages: {
    item: BomItem;
    parentLabel: string;
    fullPath: string;
    anzahlPerParent: number;
    totalAnzahl: number;
    coveredByBeistellBg: BomItem | null;
  }[];
}

export interface PhantomContainedPart {
  bauteilnummer: string;
  bezeichnung1: string;
  bezeichnung2: string;
  anzahlPerAssembly: number;
  totalAnzahl: number;
  isAssembly: boolean;
}

export interface AggregatedBeistellteil {
  key: string;
  bauteilnummer: string;
  bezeichnung1: string;
  bezeichnung2: string;
  beschreibung: string;
  isDoc: boolean;
  isAssembly: boolean;
  isPhantom: boolean;
  /** Contained direct child parts/sub-assemblies when `isPhantom` is true (printed on PDF & Excel) */
  phantomChildren: PhantomContainedPart[];
  totalAnzahl: number;
  occurrencesCount: number;
  note: string;
  buyerId: string | null;
  categoryId: string | null;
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

export interface AssemblyBeistellEntry {
  /** Unique row key (item.id when unrolled, or partKey when rolled up at an assembly level) */
  rowKey: string;
  /** Representative item (for unrolled mode this is the exact item; for rolled-up mode the first occurrence) */
  item: BomItem;
  /** All occurrences summed into this entry */
  sourceItems: BomItem[];
  isCompleteAssembly: boolean;
  isPhantom: boolean;
  /** Contained direct child parts/sub-assemblies when `isPhantom` is true (printed on PDF & Excel) */
  phantomChildren: PhantomContainedPart[];
  directParentLabel: string;
  relativePath: string;
  /** Quantity per 1 unit of the grouping assembly */
  anzahlPerAssembly: number;
  /** Total quantity across all units of the grouping assembly */
  totalAnzahl: number;
  note: string;
  buyerId: string | null;
  categoryId: string | null;
}

export interface LieferabstimmungItem {
  key: string;
  bauteilnummer: string;
  bezeichnung1: string;
  bezeichnung2: string;
  beschreibung: string;
  isDoc: boolean;
  isAssembly: boolean;
  totalAnzahl: number;
  occurrencesCount: number;
  categoryId: string | null;
  note: string;
  usages: {
    item: BomItem;
    parentLabel: string;
    totalAnzahl: number;
  }[];
}

export interface LieferabstimmungSupplierGroup {
  buyerId: string | null;
  buyerName: string;
  buyerColor: string;
  buyerDescription?: string;
  items: LieferabstimmungItem[];
  totalPieces: number;
  uniquePartsCount: number;
  categorySummary: { categoryName: string; count: number; pieces: number }[];
}

export interface AssemblyBeistellGroup {
  assemblyItem: BomItem;
  /** Full ancestor breadcrumb if grouping at depth > 1 */
  assemblyPathLabel: string;
  entries: AssemblyBeistellEntry[];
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
  /**
   * Level at which Beistellteile are grouped & summed in the By-Assembly section:
   * 0 = no rollup (show every single occurrence under its level-1 assembly),
   * 1 = sum up per level-1 assembly (e.g. per Bandelement),
   * 2 = sum up per level-2 assembly, etc.
   */
  byAssemblySummaryLevel: number;
  /** Whether to print installation locations (Einbauort / Verbauorte) in the PDF tables */
  includeInstallationLocation: boolean;
  /** Whether to print the buyer / procurement responsibility (Einkäufer) in Beistellteile & BOM tables */
  includeBuyerColumn: boolean;
  /** Sort order for exported lists (Beistellteile, Lieferabstimmung, Befestigungsmaterial); full BOM always uses numbering */
  listSortMode: SortMode;
  /** Optional filter of buyer IDs to include in Beistellteile export (null = all buyers) */
  selectedBuyerIds: string[] | null;
  /** Optional filter of category IDs to include in Beistellteile export (null = all categories) */
  selectedCategoryIds: string[] | null;
  /** Lieferabstimmung section: individual parts summed & separated by supplier (no assemblies) */
  includeLieferabstimmung: boolean;
  /** Whether to explode Beistell-Baugruppen into their individual leaf parts in Lieferabstimmung */
  lieferabstimmungExplodeAssemblies: boolean;
  /** Start each supplier on a fresh PDF page in Lieferabstimmung */
  lieferabstimmungPageBreakPerSupplier: boolean;
  includeFastenersList: boolean;
  includeFullBomHighlighted: boolean;
  fullBomRespectCurrentFilters: boolean;
  fullBomRespectCurrentDepth: boolean;
  /** Hide sub-components & screws underneath complete Beistell-Baugruppen in the exported full BOM */
  fullBomHideChildrenOfBeistellBg: boolean;
  orientation: 'landscape' | 'portrait';
}
