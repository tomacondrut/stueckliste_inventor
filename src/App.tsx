import React, { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
  Filter,
  PackageCheck,
  FileDown,
  Upload,
  Search,
  X,
  ArrowUpDown,
  ListTree,
  TableProperties,
  FolderKanban,
  Save,
  Wrench,
  Users,
  Tags,
  RefreshCw,
  GitBranch,
  Pencil,
  Plus,
  RotateCcw,
  Undo2,
} from 'lucide-react';
import { StagLogo3D } from './components/StagLogo3D';
import inventorLogoUrl from './assets/inventor_logo.png';
import type {
  ActiveViewTab,
  AddedBomItemSpec,
  AggregatedBeistellteil,
  AssemblyBeistellEntry,
  BeistellteilConfig,
  BomEdits,
  BomItem,
  Buyer,
  Category,
  ConfigScope,
  FastenerConfig,
  ParsedBom,
  PdfExportOptions,
  PersistedExportMeta,
  RevisionEntry,
  RevisionScheme,
  RevisionState,
  SavedFilter,
  SortMode,
} from './types/bom';
import {
  DEFAULT_BUYERS,
  DEFAULT_CATEGORIES,
  DEFAULT_FASTENER_CONFIG,
  UNASSIGNED_BUYER_ID,
  buildAggregatedBeistellteile,
  buildAggregatedFasteners,
  buildBeistellteileByAssembly,
  buildFlattenedTree,
  buildLieferabstimmungGroups,
  createEmptyBeistellConfig,
  evaluateFilterVisibility,
  formatQty,
  getExpandedIdsForDepth,
  isDocNumber,
  isItemBeistellteil,
  normalizeBeistellConfig,
  parseBomWithEmbeddedConfig,
  roundQty,
} from './utils/bomParser';
import { createDemoBom } from './utils/demoData';
import { generateSupplierPdf } from './utils/pdfExporter';
import { generateSupplierExcel } from './utils/excelExporter';
import {
  buildConfigJsonString,
  downloadConfigJsonFallback,
  downloadExcelBytesFallback,
  embedConfigIntoExcelBuffer,
  generateContainerId,
  getSuggestedConfigFileName,
  loadGlobalExportMeta,
  loadGlobalProjectState,
  loadPreferredScope,
  loadProjectState,
  saveGlobalExportMeta,
  saveGlobalProjectState,
  savePreferredScope,
  saveProjectState,
  type PersistedProjectState,
} from './utils/storage';
import {
  buildBaselineSummaryMap,
  buildRevisionAwareLieferabstimmung,
  computeLiveRevisionSummary,
  computeLiveRevisionSummaryFromMap,
  createInitialRevisionState,
  createRevisionSnapshot,
  findNextLowerRevisionEntry,
  formatRevisionDisplay,
  getActiveBaselineEntry,
  getDuplicateLieferPosCounts,
  getNextRevisionCode,
  getSnapshotActiveItemIds,
  normalizeRevisionState,
  reconstructBomFromSnapshot,
  setManualLieferPosNumber,
  updateLieferNumberingRegistry,
} from './utils/revisionDiff';
import {
  applyBomEdits,
  collectAddedSubtreeIds,
  compactAllUncommittedAddedItems,
  compactUncommittedAddedSiblings,
  createEmptyBomEdits,
  getNextAppendObjekt,
  getRemovedItemsOverview,
  moveAddedBomItem,
  normalizeBomEdits,
  purgeBeistellConfigIds,
  purgeExpandedIds,
  purgeSavedFilterIds,
  remapBeistellConfigIds,
  remapExpandedIds,
  remapSavedFilterIds,
  reorderAddedBomItem,
  updateAddedBomItem,
} from './utils/bomEdits';
import {
  ensureReadPermission,
  ensureWritePermission,
  loadContainerFileHandle,
  pickConfigDirectory,
  pickExcelOpenFile,
  pickExcelSaveFile,
  pickJsonOpenFile,
  pickJsonSaveFile,
  queryReadPermission,
  saveContainerFileHandle,
  supportsFileSystemAccess,
  supportsOpenFilePicker,
  writeBytesToFileHandle,
  writeTextToFileHandle,
  type FsFileHandle,
} from './utils/fileSystem';
import { UploadScreen, type PendingContainerLaunch } from './components/UploadScreen';
import { BomTreeTable } from './components/BomTreeTable';
import { BeistellAggregatedView } from './components/BeistellAggregatedView';
import { BeistellByAssemblyView } from './components/BeistellByAssemblyView';
import { FastenersView } from './components/FastenersView';
import { FilterModal } from './components/FilterModal';
import { BeistellModal } from './components/BeistellModal';
import { BuyerManagerModal } from './components/BuyerManagerModal';
import { CategoryManagerModal } from './components/CategoryManagerModal';
import { FastenerFilterModal } from './components/FastenerFilterModal';
import { PdfExportModal, type PdfModalPreset } from './components/PdfExportModal';
import { RevisionModal } from './components/RevisionModal';
import { AddBomPositionModal, type TargetParentOption } from './components/AddBomPositionModal';
import {
  ConfigManagerModal,
  type LinkedTargetInfo,
  type SyncStatusKind,
} from './components/ConfigManagerModal';

export function App() {
  const [rawBom, setRawBom] = useState<ParsedBom | null>(null);
  const [bomEdits, setBomEdits] = useState<BomEdits>(createEmptyBomEdits);
  const [editMode, setEditMode] = useState<boolean>(false);
  const [addPositionDialog, setAddPositionDialog] = useState<{
    open: boolean;
    mode: 'add' | 'edit';
    parentItem: BomItem | null;
    editingItem: BomItem | null;
  }>({ open: false, mode: 'add', parentItem: null, editingItem: null });
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // View & Navigation
  const [activeTab, setActiveTab] = useState<ActiveViewTab>('bom');
  const [depthSlider, setDepthSlider] = useState<number>(1);
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  const [sortMode, setSortMode] = useState<SortMode>('numbering');
  const [includeDoc, setIncludeDoc] = useState<boolean>(false);
  const [quickSearch, setQuickSearch] = useState<string>('');
  const [onlyBeistellteile, setOnlyBeistellteile] = useState<boolean>(false);
  const [bomBuyerFilter, setBomBuyerFilter] = useState<string | null>(null);
  const [beistellAssignScope, setBeistellAssignScope] = useState<'part' | 'position'>('part');

  // Filters, Beistellteile & Fasteners
  const [savedFilters, setSavedFilters] = useState<SavedFilter[]>([]);
  const [beistellConfig, setBeistellConfig] = useState<BeistellteilConfig>(createEmptyBeistellConfig);
  const [fastenerConfig, setFastenerConfig] = useState<FastenerConfig>(DEFAULT_FASTENER_CONFIG);
  const [activeBuyerFilter, setActiveBuyerFilter] = useState<string | null>(null);
  const [activeCategoryFilter, setActiveCategoryFilter] = useState<string | null>(null);
  const [byAssemblySummaryLevel, setByAssemblySummaryLevel] = useState<number>(1);
  const [showInstallationLocation, setShowInstallationLocation] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('inventor_bom_show_install_loc_v1');
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });

  // Revisionssystem & Export-Metadaten (Auftragsnummer, Ersteller etc.)
  const [revisionState, setRevisionState] = useState<RevisionState>(createInitialRevisionState);
  const [exportMeta, setExportMeta] = useState<PersistedExportMeta>(() => {
    const g = loadGlobalExportMeta();
    return {
      orderNumber: g.orderNumber,
      authorName: g.authorName,
      supplierName: '',
      projectTitle: '',
    };
  });

  // Modals
  const [showFilterModal, setShowFilterModal] = useState(false);
  const [showBeistellModal, setShowBeistellModal] = useState(false);
  const [showBuyerModal, setShowBuyerModal] = useState(false);
  const [showCategoryModal, setShowCategoryModal] = useState(false);
  const [showFastenerModal, setShowFastenerModal] = useState(false);
  const [showConfigModal, setShowConfigModal] = useState(false);
  const [showRevisionModal, setShowRevisionModal] = useState(false);
  const [pdfModalPreset, setPdfModalPreset] = useState<PdfModalPreset | null>(null);

  // Configuration scope, embedded source buffer & Auto-Sync state
  const [configScope, setConfigScope] = useState<ConfigScope>(() => loadPreferredScope());
  const [autoSyncEnabled, setAutoSyncEnabled] = useState<boolean>(true);
  const [linkedJsonTarget, setLinkedJsonTarget] = useState<LinkedTargetInfo | null>(null);
  const [linkedExcelTarget, setLinkedExcelTarget] = useState<LinkedTargetInfo | null>(null);
  const [syncStatus, setSyncStatus] = useState<SyncStatusKind>('idle');
  const [lastSyncedTime, setLastSyncedTime] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [configSourceNotice, setConfigSourceNotice] = useState<string | null>(null);
  const [hasSourceExcelBuffer, setHasSourceExcelBuffer] = useState<boolean>(false);
  const [pendingContainerLaunch, setPendingContainerLaunch] =
    useState<PendingContainerLaunch | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const configInputRef = useRef<HTMLInputElement | null>(null);
  const sourceExcelBufferRef = useRef<ArrayBuffer | null>(null);
  const containerIdRef = useRef<string | null>(null);
  const linkedJsonHandleRef = useRef<FsFileHandle | null>(null);
  const linkedExcelHandleRef = useRef<FsFileHandle | null>(null);
  const pendingContainerHandleRef = useRef<FsFileHandle | null>(null);
  const skipNextAutoSyncRef = useRef<boolean>(false);

  const deferredQuickSearch = useDeferredValue(quickSearch);
  const deferredExpandedIds = useDeferredValue(expandedIds);
  const deferredBeistellConfig = useDeferredValue(beistellConfig);
  const beistellConfigRef = useRef(beistellConfig);
  beistellConfigRef.current = beistellConfig;

  // Derive active revision baseline & effective BOM (applying non-destructive Edit-Mode edits + 2-stage removal)
  const activeRevisionBaseline = useMemo(
    () => getActiveBaselineEntry(revisionState),
    [revisionState]
  );

  // Memoize reconstructed baseline summary map ONCE per baseline snapshot (eliminates 1.700-row reconstruction on clicks!)
  const baselineSummaryMap = useMemo(
    () => buildBaselineSummaryMap(activeRevisionBaseline?.snapshot ?? null),
    [activeRevisionBaseline]
  );

  const baselineActiveItemIds = useMemo(
    () => getSnapshotActiveItemIds(activeRevisionBaseline?.snapshot ?? null),
    [activeRevisionBaseline]
  );

  // Memoize reconstructed baseline BOM/config ONCE per baseline for fast Lieferabstimmung Pos. lookup
  const baselineLieferContext = useMemo(() => {
    if (!activeRevisionBaseline) return null;
    return {
      bom: reconstructBomFromSnapshot(activeRevisionBaseline.snapshot),
      beistellConfig: normalizeBeistellConfig(activeRevisionBaseline.snapshot.beistellConfig),
      includeDoc: activeRevisionBaseline.snapshot.includeDoc,
    };
  }, [activeRevisionBaseline]);

  const bom = useMemo(
    () => (rawBom ? applyBomEdits(rawBom, bomEdits, baselineActiveItemIds) : null),
    [rawBom, bomEdits, baselineActiveItemIds]
  );

  const deferredBom = useDeferredValue(bom);

  const removedItemsOverview = useMemo(
    () => (rawBom ? getRemovedItemsOverview(rawBom, bomEdits, baselineActiveItemIds) : []),
    [rawBom, bomEdits, baselineActiveItemIds]
  );

  // Set of all item IDs that were ever frozen in any released revision snapshot
  const releasedItemIds = useMemo(() => {
    const ids = new Set<string>();
    for (const h of revisionState.history) {
      const snapIds = getSnapshotActiveItemIds(h.snapshot);
      if (snapIds) {
        for (const id of snapIds) ids.add(id);
      }
    }
    return ids;
  }, [revisionState.history]);

  // Newly created items within the current working revision (can be renamed, reordered, moved)
  const { editableNewItemIds, canMoveUpIds, canMoveDownIds } = useMemo(() => {
    const editable = new Set<string>();
    const up = new Set<string>();
    const down = new Set<string>();
    const removedSet = new Set(bomEdits.removedItemIds);
    const byParent = new Map<string, { id: string; segs: number[] }[]>();

    for (const a of bomEdits.addedItems) {
      if (releasedItemIds.has(a.id) || removedSet.has(a.id)) continue;
      editable.add(a.id);
      if (!includeDoc && isDocNumber(a.bauteilnummer)) continue;
      const pKey = a.parentId ?? '__ROOT__';
      const arr = byParent.get(pKey) ?? [];
      arr.push({
        id: a.id,
        segs: a.objekt
          .split('.')
          .map((s) => parseInt(s, 10) || 0),
      });
      byParent.set(pKey, arr);
    }

    for (const list of byParent.values()) {
      if (list.length <= 1) continue;
      list.sort((x, y) => {
        const len = Math.max(x.segs.length, y.segs.length);
        for (let i = 0; i < len; i++) {
          const diff = (x.segs[i] ?? -1) - (y.segs[i] ?? -1);
          if (diff !== 0) return diff;
        }
        return 0;
      });
      for (let i = 0; i < list.length; i++) {
        if (i > 0) up.add(list[i].id);
        if (i < list.length - 1) down.add(list[i].id);
      }
    }

    return { editableNewItemIds: editable, canMoveUpIds: up, canMoveDownIds: down };
  }, [bomEdits.addedItems, bomEdits.removedItemIds, releasedItemIds, includeDoc]);

  // Detect if any uncommitted newly added item has an outdated/gap Objekt number (e.g. 135 instead of 33)
  const hasCompactableNewItemNumbers = useMemo(() => {
    if (!rawBom || editableNewItemIds.size === 0) return false;
    const preview = compactAllUncommittedAddedItems(rawBom, bomEdits, releasedItemIds, includeDoc);
    return Object.keys(preview.idMap).length > 0;
  }, [rawBom, bomEdits, releasedItemIds, includeDoc, editableNewItemIds.size]);

  const applyIdRemapToSecondaryState = useCallback((idMap: Record<string, string>) => {
    if (Object.keys(idMap).length === 0) return;
    setBeistellConfig((prev) => remapBeistellConfigIds(prev, idMap));
    setSavedFilters((prev) => remapSavedFilterIds(prev, idMap));
    setExpandedIds((prev) => remapExpandedIds(prev, idMap));
  }, []);

  // Build current PersistedProjectState snapshot
  const buildCurrentPersistedState = useCallback(
    (overrideScope?: ConfigScope): PersistedProjectState | null => {
      if (!bom) return null;
      if (!containerIdRef.current) {
        containerIdRef.current = generateContainerId();
      }
      return {
        version: 1,
        scope: overrideScope ?? configScope,
        fileName: bom.fileName,
        containerId: containerIdRef.current,
        includeDoc,
        savedFilters,
        beistellConfig,
        fastenerConfig,
        revisionState,
        exportMeta,
        bomEdits,
        updatedAt: Date.now(),
      };
    },
    [
      bom,
      configScope,
      includeDoc,
      savedFilters,
      beistellConfig,
      fastenerConfig,
      revisionState,
      exportMeta,
      bomEdits,
    ]
  );

  // Initialize state when loading a BOM (embedded Excel config > file-specific/global localStorage)
  const initializeBom = useCallback(
    (
      parsed: ParsedBom,
      rawBuffer: ArrayBuffer | null,
      embeddedConfig: PersistedProjectState | null,
      prefillDemoBeistell = false,
      sourceHandle?: FsFileHandle | null,
      overrideContainerId?: string | null
    ) => {
      sourceExcelBufferRef.current = rawBuffer ? rawBuffer.slice(0) : null;
      setHasSourceExcelBuffer(Boolean(rawBuffer));

      const resolvedContainerId =
        embeddedConfig?.containerId || overrideContainerId || generateContainerId();
      containerIdRef.current = resolvedContainerId;

      // Clear or bind file-specific Excel handle when opening a workbook
      if (sourceHandle && embeddedConfig && sourceHandle.name.toLowerCase().endsWith('.xlsx')) {
        linkedExcelHandleRef.current = sourceHandle;
        setLinkedExcelTarget({ label: sourceHandle.name });
      } else {
        linkedExcelHandleRef.current = null;
        setLinkedExcelTarget(null);
      }
      if (sourceHandle) {
        void saveContainerFileHandle(resolvedContainerId, parsed.fileName, sourceHandle);
        if (sourceHandle.name !== parsed.fileName) {
          void saveContainerFileHandle(resolvedContainerId, sourceHandle.name, sourceHandle);
        }
      }
      if (configScope !== 'global') {
        linkedJsonHandleRef.current = null;
        setLinkedJsonTarget(null);
      }

      // Clear any deep-link launch banner & clean URL query parameters
      pendingContainerHandleRef.current = null;
      setPendingContainerLaunch(null);
      try {
        if (window.location.search) {
          const cleanUrl = `${window.location.origin}${window.location.pathname}${window.location.hash}`;
          window.history.replaceState({}, '', cleanUrl);
        }
      } catch {
        // Ignore history API errors
      }

      skipNextAutoSyncRef.current = true;
      setRawBom(parsed);
      setEditMode(false);
      setAddPositionDialog({ open: false, mode: 'add', parentItem: null, editingItem: null });
      setErrorMessage(null);
      setActiveTab('bom');
      setDepthSlider(1);
      setExpandedIds(new Set());
      setQuickSearch('');
      setOnlyBeistellteile(false);
      setBomBuyerFilter(null);
      setActiveBuyerFilter(null);
      setActiveCategoryFilter(null);
      setByAssemblySummaryLevel(1);

      const fileRestored = loadProjectState(parsed.fileName);
      const globalRestored = loadGlobalProjectState();
      const globalMeta = loadGlobalExportMeta();
      const mergeExportMeta = (proj?: Partial<PersistedExportMeta> | null): PersistedExportMeta => ({
        orderNumber: proj?.orderNumber || globalMeta.orderNumber || '',
        authorName: proj?.authorName || globalMeta.authorName || '',
        supplierName: proj?.supplierName || '',
        projectTitle: proj?.projectTitle || '',
      });

      if (embeddedConfig) {
        setIncludeDoc(Boolean(embeddedConfig.includeDoc));
        setSavedFilters(Array.isArray(embeddedConfig.savedFilters) ? embeddedConfig.savedFilters : []);
        setBeistellConfig(normalizeBeistellConfig(embeddedConfig.beistellConfig));
        setFastenerConfig(embeddedConfig.fastenerConfig || DEFAULT_FASTENER_CONFIG);
        setConfigScope(embeddedConfig.scope ?? 'current_file');
        setRevisionState(
          normalizeRevisionState(embeddedConfig.revisionState ?? fileRestored?.revisionState)
        );
        setBomEdits(normalizeBomEdits(embeddedConfig.bomEdits ?? fileRestored?.bomEdits));
        setExportMeta(mergeExportMeta(embeddedConfig.exportMeta ?? fileRestored?.exportMeta));
        setConfigSourceNotice('Eingebettete Konfiguration aus Excel geladen');
      } else if (configScope === 'global' && globalRestored) {
        setIncludeDoc(Boolean(globalRestored.includeDoc));
        setSavedFilters(Array.isArray(globalRestored.savedFilters) ? globalRestored.savedFilters : []);
        setBeistellConfig(normalizeBeistellConfig(globalRestored.beistellConfig));
        setFastenerConfig(globalRestored.fastenerConfig || DEFAULT_FASTENER_CONFIG);
        setRevisionState(normalizeRevisionState(fileRestored?.revisionState));
        setBomEdits(normalizeBomEdits(fileRestored?.bomEdits));
        setExportMeta(mergeExportMeta(fileRestored?.exportMeta ?? globalRestored.exportMeta));
        setConfigSourceNotice('Globale Konfiguration automatisch angewendet');
      } else if (fileRestored) {
        setIncludeDoc(Boolean(fileRestored.includeDoc));
        setSavedFilters(Array.isArray(fileRestored.savedFilters) ? fileRestored.savedFilters : []);
        setBeistellConfig(normalizeBeistellConfig(fileRestored.beistellConfig));
        setFastenerConfig(fileRestored.fastenerConfig || DEFAULT_FASTENER_CONFIG);
        setRevisionState(normalizeRevisionState(fileRestored.revisionState));
        setBomEdits(normalizeBomEdits(fileRestored.bomEdits));
        setExportMeta(mergeExportMeta(fileRestored.exportMeta));
        setConfigSourceNotice(null);
      } else if (globalRestored && !prefillDemoBeistell) {
        setIncludeDoc(Boolean(globalRestored.includeDoc));
        setSavedFilters(Array.isArray(globalRestored.savedFilters) ? globalRestored.savedFilters : []);
        setBeistellConfig(normalizeBeistellConfig(globalRestored.beistellConfig));
        setFastenerConfig(globalRestored.fastenerConfig || DEFAULT_FASTENER_CONFIG);
        setRevisionState(createInitialRevisionState());
        setBomEdits(createEmptyBomEdits());
        setExportMeta(mergeExportMeta(globalRestored.exportMeta));
        setConfigScope('global');
        setConfigSourceNotice('Globale Konfiguration automatisch angewendet');
      } else {
        setIncludeDoc(false);
        setSavedFilters([]);
        setFastenerConfig(DEFAULT_FASTENER_CONFIG);
        setRevisionState(createInitialRevisionState());
        setBomEdits(createEmptyBomEdits());
        setExportMeta(mergeExportMeta(null));
        setConfigSourceNotice(null);
        if (prefillDemoBeistell) {
          setBeistellConfig({
            suppliedPartNumbers: ['75501', '78900', '79100', '79110'],
            suppliedPositions: [],
            excludedPositions: [],
            notes: {
              '78900': 'Beistellung ab Werk inkl. Prüfprotokoll',
              '75501': 'Anlieferung gemeinsam mit Antriebspaket',
            },
            buyers: DEFAULT_BUYERS.map((b) => ({ ...b })),
            buyerAssignments: {
              '78900': 'buyer_zukauf_wir',
              '75501': 'buyer_zwischenlieferant',
              '79100': 'buyer_zukauf_wir',
              '79110': 'buyer_zukauf_wir',
            },
            categories: DEFAULT_CATEGORIES.map((c) => ({ ...c })),
            categoryAssignments: {
              '78900': 'cat_emsr',
              '75501': 'cat_mechanik',
              '79100': 'cat_emsr',
              '79110': 'cat_emsr',
            },
            phantomPartNumbers: [],
          });
        } else {
          setBeistellConfig(createEmptyBeistellConfig());
        }
      }
    },
    [configScope]
  );

  // Debounced auto-persist to localStorage (prevents multi-MB synchronous JSON.stringify blocking every click)
  // + immediate flush on page unload so zero edits are ever lost.
  const latestPersistRef = useRef<{ snapshot: PersistedProjectState; scope: ConfigScope } | null>(
    null
  );

  useEffect(() => {
    const snapshot = buildCurrentPersistedState();
    if (!snapshot) return;
    latestPersistRef.current = { snapshot, scope: configScope };
    savePreferredScope(configScope);

    const timer = window.setTimeout(() => {
      const pending = latestPersistRef.current;
      if (!pending) return;
      latestPersistRef.current = null;
      if (pending.scope === 'global') {
        saveGlobalProjectState(pending.snapshot);
      } else {
        saveProjectState(pending.snapshot);
      }
    }, 700);

    return () => window.clearTimeout(timer);
  }, [buildCurrentPersistedState, configScope]);

  useEffect(() => {
    const flushBeforeUnload = () => {
      const pending = latestPersistRef.current;
      if (!pending) return;
      latestPersistRef.current = null;
      if (pending.scope === 'global') {
        saveGlobalProjectState(pending.snapshot);
      } else {
        saveProjectState(pending.snapshot);
      }
    };
    window.addEventListener('beforeunload', flushBeforeUnload);
    return () => window.removeEventListener('beforeunload', flushBeforeUnload);
  }, []);

  // Write current configuration to linked disk file handle(s)
  const syncToLinkedHandles = useCallback(
    async (
      targets: { json?: boolean; excel?: boolean },
      overrideScope?: ConfigScope
    ): Promise<void> => {
      const snapshot = buildCurrentPersistedState(overrideScope);
      if (!snapshot) return;

      const writeJson = Boolean(targets.json && linkedJsonHandleRef.current);
      const writeExcel = Boolean(
        targets.excel && linkedExcelHandleRef.current && sourceExcelBufferRef.current
      );
      if (!writeJson && !writeExcel) return;

      setSyncStatus('saving');
      setSyncError(null);
      try {
        if (writeJson && linkedJsonHandleRef.current) {
          const ok = await ensureWritePermission(linkedJsonHandleRef.current);
          if (!ok) throw new Error('Schreibberechtigung für die JSON-Datei wurde nicht erteilt.');
          const jsonText = buildConfigJsonString(snapshot);
          await writeTextToFileHandle(linkedJsonHandleRef.current, jsonText);
        }
        if (writeExcel && linkedExcelHandleRef.current && sourceExcelBufferRef.current) {
          const ok = await ensureWritePermission(linkedExcelHandleRef.current);
          if (!ok) throw new Error('Schreibberechtigung für die Excel-Datei wurde nicht erteilt.');
          const bytes = await embedConfigIntoExcelBuffer(sourceExcelBufferRef.current, snapshot);
          await writeBytesToFileHandle(linkedExcelHandleRef.current, bytes);
          void saveContainerFileHandle(
            snapshot.containerId,
            linkedExcelHandleRef.current.name,
            linkedExcelHandleRef.current
          );
          if (snapshot.fileName !== linkedExcelHandleRef.current.name) {
            void saveContainerFileHandle(
              snapshot.containerId,
              snapshot.fileName,
              linkedExcelHandleRef.current
            );
          }
          const copy = new Uint8Array(bytes.byteLength);
          copy.set(bytes);
          sourceExcelBufferRef.current = copy.buffer;
        }
        setSyncStatus('saved');
        setLastSyncedTime(
          new Date().toLocaleTimeString('de-DE', {
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
          })
        );
      } catch (err) {
        setSyncStatus('error');
        setSyncError(
          err instanceof Error
            ? err.message
            : 'Automatische Aktualisierung der Datei fehlgeschlagen.'
        );
      }
    },
    [buildCurrentPersistedState]
  );

  // Debounced Auto-Sync whenever settings change:
  // - Lightweight JSON config syncs after 800 ms
  // - Heavy Excel .xlsx re-zipping waits 2.6 s so rapid clicking never freezes the main thread!
  useEffect(() => {
    if (!bom || !autoSyncEnabled) return;
    const hasJson = Boolean(linkedJsonHandleRef.current);
    const hasExcel = Boolean(linkedExcelHandleRef.current);
    if (!hasJson && !hasExcel) return;
    if (skipNextAutoSyncRef.current) {
      skipNextAutoSyncRef.current = false;
      return;
    }

    const jsonTimer = hasJson
      ? window.setTimeout(() => {
          void syncToLinkedHandles({ json: true, excel: false });
        }, 800)
      : null;

    const excelTimer = hasExcel
      ? window.setTimeout(() => {
          void syncToLinkedHandles({ json: false, excel: true });
        }, 2600)
      : null;

    return () => {
      if (jsonTimer !== null) window.clearTimeout(jsonTimer);
      if (excelTimer !== null) window.clearTimeout(excelTimer);
    };
  }, [
    bom,
    autoSyncEnabled,
    configScope,
    includeDoc,
    savedFilters,
    beistellConfig,
    fastenerConfig,
    revisionState,
    exportMeta,
    bomEdits,
    syncToLinkedHandles,
  ]);

  const handleFileSelected = useCallback(
    async (
      file: File,
      sourceHandle?: FsFileHandle | null,
      overrideContainerId?: string | null
    ) => {
      try {
        const buffer = await file.arrayBuffer();
        const { bom: parsed, embeddedConfig } = parseBomWithEmbeddedConfig(buffer, file.name);
        initializeBom(parsed, buffer, embeddedConfig, false, sourceHandle, overrideContainerId);
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Die Datei konnte nicht gelesen werden. Bitte prüfen Sie das Excel-Format.';
        setErrorMessage(msg);
      }
    },
    [initializeBom]
  );

  const handleOpenExcelFileInteractive = useCallback(
    async (overrideContainerId?: string | null) => {
      if (supportsOpenFilePicker()) {
        try {
          const picked = await pickExcelOpenFile();
          if (picked) {
            await handleFileSelected(picked.file, picked.handle, overrideContainerId);
          }
          return;
        } catch (err) {
          const msg =
            err instanceof Error
              ? err.message
              : 'Die Excel-Datei konnte nicht geöffnet werden.';
          setErrorMessage(msg);
          return;
        }
      }
      fileInputRef.current?.click();
    },
    [handleFileSelected]
  );

  // Startup check: if opened from an Excel container cover link (?container=...&file=...),
  // automatically look up the persisted FileSystemFileHandle in IndexedDB.
  useEffect(() => {
    let cancelled = false;
    const params = new URLSearchParams(window.location.search);
    const containerId = params.get('container')?.trim() || null;
    const fileName = params.get('file')?.trim() || '';
    if (!containerId && !fileName) return;

    setPendingContainerLaunch({
      containerId,
      fileName: fileName || 'Excel-Stückliste (.xlsx)',
      hasSavedHandle: false,
      checking: true,
      opening: false,
      error: null,
    });

    (async () => {
      const record = await loadContainerFileHandle(containerId, fileName);
      if (cancelled) return;
      if (record?.handle) {
        pendingContainerHandleRef.current = record.handle;
        const perm = await queryReadPermission(record.handle);
        if (cancelled) return;
        if (perm === 'granted') {
          try {
            const file = await record.handle.getFile();
            if (cancelled) return;
            await handleFileSelected(file, record.handle, containerId);
            return;
          } catch {
            // Fall through to 1-click button if file moved or needs re-selection
          }
        }
        setPendingContainerLaunch({
          containerId,
          fileName: record.fileName || fileName || record.handle.name,
          hasSavedHandle: true,
          checking: false,
          opening: false,
          error: null,
        });
      } else {
        setPendingContainerLaunch({
          containerId,
          fileName: fileName || 'Excel-Stückliste (.xlsx)',
          hasSavedHandle: false,
          checking: false,
          opening: false,
          error: null,
        });
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [handleFileSelected]);

  const handleOpenPendingContainer = useCallback(async () => {
    if (!pendingContainerLaunch) return;
    const savedHandle = pendingContainerHandleRef.current;
    if (savedHandle && pendingContainerLaunch.hasSavedHandle) {
      setPendingContainerLaunch((prev) => (prev ? { ...prev, opening: true, error: null } : null));
      try {
        // Try readwrite first (so Auto-Sync works right away), fall back to read-only
        let granted = await ensureWritePermission(savedHandle);
        if (!granted) {
          granted = await ensureReadPermission(savedHandle);
        }
        if (!granted) {
          setPendingContainerLaunch((prev) =>
            prev
              ? {
                  ...prev,
                  opening: false,
                  error: 'Der Dateizugriff wurde nicht freigegeben. Bitte erneut versuchen oder Datei manuell auswählen.',
                }
              : null
          );
          return;
        }
        const file = await savedHandle.getFile();
        await handleFileSelected(file, savedHandle, pendingContainerLaunch.containerId);
      } catch {
        // File might have been moved/renamed — offer one-time re-selection
        pendingContainerHandleRef.current = null;
        setPendingContainerLaunch((prev) =>
          prev
            ? {
                ...prev,
                hasSavedHandle: false,
                opening: false,
                error:
                  'Die gespeicherte Datei wurde am ursprünglichen Ort nicht gefunden (evtl. verschoben oder umbenannt). Bitte einmalig neu auswählen.',
              }
            : null
        );
      }
      return;
    }

    await handleOpenExcelFileInteractive(pendingContainerLaunch.containerId);
  }, [pendingContainerLaunch, handleFileSelected, handleOpenExcelFileInteractive]);

  const handleLoadDemo = useCallback(() => {
    try {
      const { bom: demo, rawBuffer } = createDemoBom();
      initializeBom(demo, rawBuffer, null, true);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Demo konnte nicht geladen werden.');
    }
  }, [initializeBom]);

  const applyLoadedConfigObject = useCallback((parsed: PersistedProjectState) => {
    skipNextAutoSyncRef.current = true;
    setIncludeDoc(Boolean(parsed.includeDoc));
    setSavedFilters(Array.isArray(parsed.savedFilters) ? parsed.savedFilters : []);
    setBeistellConfig(normalizeBeistellConfig(parsed.beistellConfig));
    if (parsed.fastenerConfig) setFastenerConfig(parsed.fastenerConfig);
    if (parsed.revisionState) {
      setRevisionState(normalizeRevisionState(parsed.revisionState));
    }
    if (parsed.bomEdits) {
      setBomEdits(normalizeBomEdits(parsed.bomEdits));
    }
    if (parsed.exportMeta) {
      const globalMeta = loadGlobalExportMeta();
      setExportMeta({
        orderNumber: parsed.exportMeta.orderNumber || globalMeta.orderNumber || '',
        authorName: parsed.exportMeta.authorName || globalMeta.authorName || '',
        supplierName: parsed.exportMeta.supplierName || '',
        projectTitle: parsed.exportMeta.projectTitle || '',
      });
    }
    if (parsed.scope === 'global' || parsed.scope === 'current_file') {
      setConfigScope(parsed.scope);
    }
  }, []);

  const handleImportConfigJson = useCallback(
    async (file: File, handle?: FsFileHandle | null) => {
      try {
        const text = await file.text();
        const parsed = JSON.parse(text) as PersistedProjectState;
        if (parsed && parsed.version === 1) {
          applyLoadedConfigObject(parsed);
          if (handle) {
            linkedJsonHandleRef.current = handle;
            setLinkedJsonTarget({ label: handle.name });
            setSyncStatus('saved');
            setSyncError(null);
            setLastSyncedTime(
              new Date().toLocaleTimeString('de-DE', {
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit',
              })
            );
          }
          setConfigSourceNotice(`Konfiguration „${file.name}“ geladen`);
        }
      } catch {
        alert('Die Konfigurationsdatei (JSON) konnte nicht geladen werden.');
      }
    },
    [applyLoadedConfigObject]
  );

  const handlePickJsonDirectoryAndSave = useCallback(
    async (rawFileName: string) => {
      const dirHandle = await pickConfigDirectory();
      if (!dirHandle) return;
      const safeName = rawFileName.trim().endsWith('.json')
        ? rawFileName.trim()
        : `${rawFileName.trim() || 'konfiguration'}.json`;
      const fileHandle = await dirHandle.getFileHandle(safeName, { create: true });
      linkedJsonHandleRef.current = fileHandle;
      setLinkedJsonTarget({ label: fileHandle.name, folderName: dirHandle.name });
      await syncToLinkedHandles({ json: true });
    },
    [syncToLinkedHandles]
  );

  const handlePickJsonFileAndSave = useCallback(
    async (rawFileName: string) => {
      const safeName = rawFileName.trim().endsWith('.json')
        ? rawFileName.trim()
        : `${rawFileName.trim() || 'konfiguration'}.json`;
      const fileHandle = await pickJsonSaveFile(safeName);
      if (!fileHandle) return;
      linkedJsonHandleRef.current = fileHandle;
      setLinkedJsonTarget({ label: fileHandle.name });
      await syncToLinkedHandles({ json: true });
    },
    [syncToLinkedHandles]
  );

  const handlePickExcelAndEmbedSave = useCallback(async () => {
    if (!bom || !sourceExcelBufferRef.current) return;
    const fileHandle = await pickExcelSaveFile(bom.fileName);
    if (!fileHandle) return;
    linkedExcelHandleRef.current = fileHandle;
    setLinkedExcelTarget({ label: fileHandle.name });
    await syncToLinkedHandles({ excel: true });
  }, [bom, syncToLinkedHandles]);

  const handleDownloadEmbeddedExcelFallback = useCallback(async () => {
    const snapshot = buildCurrentPersistedState();
    if (!snapshot || !bom || !sourceExcelBufferRef.current) return;
    const bytes = await embedConfigIntoExcelBuffer(sourceExcelBufferRef.current, snapshot);
    downloadExcelBytesFallback(bytes, bom.fileName);
  }, [bom, buildCurrentPersistedState]);

  const handleLoadJsonConfigInteractive = useCallback(async () => {
    if (supportsFileSystemAccess()) {
      const picked = await pickJsonOpenFile();
      if (picked) {
        await handleImportConfigJson(picked.file, picked.handle);
      }
      return;
    }
    configInputRef.current?.click();
  }, [handleImportConfigJson]);

  const handleApplyGlobalProfile = useCallback(() => {
    const g = loadGlobalProjectState();
    if (!g) return;
    applyLoadedConfigObject(g);
    setConfigScope('global');
    setConfigSourceNotice('Globales Profil angewendet');
  }, [applyLoadedConfigObject]);

  // Occurrence counts per Bauteilnummer (respecting DOC toggle & excluding removed strikethrough rows)
  const partOccurrenceCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    if (!bom) return counts;
    for (const item of bom.items) {
      if (item.removalStatus === 'strikethrough') continue;
      if (!includeDoc && item.isDoc) continue;
      if (item.bauteilnummer) {
        counts[item.bauteilnummer] = (counts[item.bauteilnummer] ?? 0) + 1;
      }
    }
    return counts;
  }, [bom, includeDoc]);

  // Visibility evaluation (DOC + Saved Filters + Quick Search + Only Beistellteile)
  const visibility = useMemo(() => {
    if (!bom) {
      return {
        visibleIds: new Set<string>(),
        contextOnlyIds: new Set<string>(),
        directMatchCount: 0,
        effectiveMaxDepth: 1,
      };
    }
    return evaluateFilterVisibility(
      bom,
      includeDoc,
      savedFilters,
      deferredQuickSearch,
      onlyBeistellteile,
      beistellConfig,
      bomBuyerFilter
    );
  }, [
    bom,
    includeDoc,
    savedFilters,
    deferredQuickSearch,
    onlyBeistellteile,
    beistellConfig,
    bomBuyerFilter,
  ]);

  // Clamp depth slider if effectiveMaxDepth shrinks (e.g. when DOC numbers are hidden)
  const maxSliderDepth = Math.max(1, visibility.effectiveMaxDepth);
  const clampedDepthSlider = Math.min(depthSlider, maxSliderDepth);

  const handleDepthSliderChange = useCallback(
    (newDepth: number) => {
      setDepthSlider(newDepth);
      if (!bom) return;
      setExpandedIds(getExpandedIdsForDepth(bom, newDepth));
    },
    [bom]
  );

  const handleToggleExpand = useCallback((id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  // Auto-expand matched branches during quick search / include-only filter / only-Beistellteile / buyer filter
  const autoExpandForSearch =
    deferredQuickSearch.trim().length > 0 ||
    onlyBeistellteile ||
    bomBuyerFilter !== null ||
    savedFilters.some((f) => f.enabled && f.mode === 'include_only_checked');

  const flattenedRows = useMemo(() => {
    if (!bom) return [];
    return buildFlattenedTree(
      bom,
      visibility.visibleIds,
      visibility.contextOnlyIds,
      deferredExpandedIds,
      'numbering',
      beistellConfig,
      autoExpandForSearch
    );
  }, [
    bom,
    visibility.visibleIds,
    visibility.contextOnlyIds,
    deferredExpandedIds,
    beistellConfig,
    autoExpandForSearch,
  ]);

  // Beistellteile derived views (use live config on active tab, deferred off-tab so clicks stay < 15 ms)
  const aggBeistellSourceConfig =
    activeTab === 'beistell_aggregated' || pdfModalPreset !== null
      ? beistellConfig
      : deferredBeistellConfig;
  const aggBeistellSourceBom =
    activeTab === 'beistell_aggregated' || pdfModalPreset !== null ? bom : deferredBom;

  const allAggregatedBeistellteile = useMemo(() => {
    if (!aggBeistellSourceBom) return [];
    return buildAggregatedBeistellteile(
      aggBeistellSourceBom,
      aggBeistellSourceConfig,
      includeDoc,
      sortMode,
      null
    );
  }, [aggBeistellSourceBom, aggBeistellSourceConfig, includeDoc, sortMode]);

  const activeBuyerFilterArray = useMemo(
    () => (activeBuyerFilter ? [activeBuyerFilter] : null),
    [activeBuyerFilter]
  );

  const activeCategoryFilterArray = useMemo(
    () => (activeCategoryFilter ? [activeCategoryFilter] : null),
    [activeCategoryFilter]
  );

  const aggregatedBeistellteile = useMemo(() => {
    if (!aggBeistellSourceBom) return [];
    // Reuse allAggregatedBeistellteile directly when no buyer/category filter is active (avoids duplicate full scan!)
    if (!activeBuyerFilterArray && !activeCategoryFilterArray) {
      return allAggregatedBeistellteile;
    }
    return buildAggregatedBeistellteile(
      aggBeistellSourceBom,
      aggBeistellSourceConfig,
      includeDoc,
      sortMode,
      activeBuyerFilterArray,
      activeCategoryFilterArray
    );
  }, [
    aggBeistellSourceBom,
    aggBeistellSourceConfig,
    includeDoc,
    sortMode,
    activeBuyerFilterArray,
    activeCategoryFilterArray,
    allAggregatedBeistellteile,
  ]);

  const byAssemblySourceConfig =
    activeTab === 'beistell_by_assembly' || pdfModalPreset !== null
      ? beistellConfig
      : deferredBeistellConfig;
  const byAssemblySourceBom =
    activeTab === 'beistell_by_assembly' || pdfModalPreset !== null ? bom : deferredBom;

  const byAssemblyBeistellteile = useMemo(() => {
    if (!byAssemblySourceBom) return [];
    return buildBeistellteileByAssembly(
      byAssemblySourceBom,
      byAssemblySourceConfig,
      includeDoc,
      sortMode,
      byAssemblySummaryLevel,
      activeBuyerFilterArray,
      activeCategoryFilterArray
    );
  }, [
    byAssemblySourceBom,
    byAssemblySourceConfig,
    includeDoc,
    sortMode,
    byAssemblySummaryLevel,
    activeBuyerFilterArray,
    activeCategoryFilterArray,
  ]);

  // Only compute Lieferabstimmung groups when the Export modal is actually open!
  const lieferabstimmungGroups = useMemo(() => {
    if (!bom || !pdfModalPreset) return [];
    return buildLieferabstimmungGroups(bom, beistellConfig, includeDoc, sortMode, false, null, null);
  }, [bom, beistellConfig, includeDoc, sortMode, pdfModalPreset]);

  // Live per-supplier Excel Lieferabstimmung Pos. map & duplicate detection when filtered by a buyer in Gesamtübersicht
  const liveSupplierLieferData = useMemo(() => {
    if (
      !aggBeistellSourceBom ||
      activeTab !== 'beistell_aggregated' ||
      activeBuyerFilter === null
    ) {
      return {
        posMap: null as Map<string, number> | null,
        duplicateCounts: new Map<number, number>(),
      };
    }
    const lieferSort: SortMode = sortMode === 'numbering' ? 'category_asc' : sortMode;
    const currGroups = buildLieferabstimmungGroups(
      aggBeistellSourceBom,
      aggBeistellSourceConfig,
      includeDoc,
      lieferSort,
      false,
      [activeBuyerFilter],
      null
    );
    const baseGroups = baselineLieferContext
      ? buildLieferabstimmungGroups(
          baselineLieferContext.bom,
          baselineLieferContext.beistellConfig,
          baselineLieferContext.includeDoc,
          lieferSort,
          false,
          [activeBuyerFilter],
          null
        )
      : null;
    const revGroups = buildRevisionAwareLieferabstimmung(currGroups, baseGroups, revisionState);
    const targetGroup = revGroups.find(
      (g) => (g.buyerId ?? UNASSIGNED_BUYER_ID) === activeBuyerFilter
    );
    const posMap = new Map<string, number>();
    if (targetGroup) {
      for (const row of targetGroup.rows) {
        if (row.status !== 'removed') {
          posMap.set(row.item.key, row.posNumber);
        }
      }
      return {
        posMap,
        duplicateCounts: getDuplicateLieferPosCounts(targetGroup.rows),
      };
    }
    return {
      posMap,
      duplicateCounts: new Map<number, number>(),
    };
  }, [
    aggBeistellSourceBom,
    aggBeistellSourceConfig,
    activeTab,
    activeBuyerFilter,
    includeDoc,
    sortMode,
    baselineLieferContext,
    revisionState,
  ]);

  const handleToggleShowInstallationLocation = useCallback(() => {
    setShowInstallationLocation((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('inventor_bom_show_install_loc_v1', String(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);

  const handleChangeLieferPosNumber = useCallback(
    (partKey: string, newPosNumber: number) => {
      if (!bom || activeBuyerFilter === null) return;
      const lieferSort: SortMode = sortMode === 'numbering' ? 'category_asc' : sortMode;
      const currGroups = buildLieferabstimmungGroups(
        bom,
        beistellConfig,
        includeDoc,
        lieferSort,
        false,
        [activeBuyerFilter],
        null
      );
      const baseGroups = baselineLieferContext
        ? buildLieferabstimmungGroups(
            baselineLieferContext.bom,
            baselineLieferContext.beistellConfig,
            baselineLieferContext.includeDoc,
            lieferSort,
            false,
            [activeBuyerFilter],
            null
          )
        : null;
      setRevisionState((prev) =>
        setManualLieferPosNumber(
          prev,
          currGroups,
          baseGroups,
          activeBuyerFilter,
          partKey,
          newPosNumber
        )
      );
    },
    [bom, beistellConfig, includeDoc, sortMode, activeBuyerFilter, baselineLieferContext]
  );

  const lieferabstimmungPartsCount = useMemo(
    () => lieferabstimmungGroups.reduce((s, g) => s + g.uniquePartsCount, 0),
    [lieferabstimmungGroups]
  );

  const buyerAssignmentCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const item of allAggregatedBeistellteile) {
      if (item.buyerId) {
        counts[item.buyerId] = (counts[item.buyerId] ?? 0) + 1;
      }
    }
    return counts;
  }, [allAggregatedBeistellteile]);

  const categoryAssignmentCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const item of allAggregatedBeistellteile) {
      if (item.categoryId) {
        counts[item.categoryId] = (counts[item.categoryId] ?? 0) + 1;
      }
    }
    return counts;
  }, [allAggregatedBeistellteile]);

  const fastenersSourceConfig =
    activeTab === 'fasteners' || pdfModalPreset !== null
      ? beistellConfig
      : deferredBeistellConfig;
  const fastenersSourceBom =
    activeTab === 'fasteners' || pdfModalPreset !== null ? bom : deferredBom;

  const aggregatedFasteners = useMemo(() => {
    if (!fastenersSourceBom) return [];
    return buildAggregatedFasteners(
      fastenersSourceBom,
      fastenerConfig,
      fastenersSourceConfig,
      includeDoc,
      sortMode
    );
  }, [fastenersSourceBom, fastenerConfig, fastenersSourceConfig, includeDoc, sortMode]);

  // Apply Schnellsuche across Beistellteile & Befestigungsmaterial tabs as well
  const quickSearchTokens = useMemo(() => {
    const q = deferredQuickSearch.trim().toLowerCase();
    return q ? q.split(/\s+/).filter(Boolean) : [];
  }, [deferredQuickSearch]);

  const filteredAggregatedBeistellteile = useMemo(() => {
    if (quickSearchTokens.length === 0) return aggregatedBeistellteile;
    return aggregatedBeistellteile.filter((agg) => {
      const buyerName = beistellConfig.buyers.find((b) => b.id === agg.buyerId)?.name ?? '';
      const catName = beistellConfig.categories.find((c) => c.id === agg.categoryId)?.name ?? '';
      const hay = [
        agg.bauteilnummer,
        agg.bezeichnung1,
        agg.bezeichnung2,
        agg.beschreibung,
        agg.note,
        buyerName,
        catName,
        ...agg.usages.map((u) => `${u.item.objekt} ${u.fullPath}`),
      ]
        .join(' ')
        .toLowerCase();
      return quickSearchTokens.every((t) => hay.includes(t));
    });
  }, [aggregatedBeistellteile, quickSearchTokens, beistellConfig.buyers, beistellConfig.categories]);

  const filteredByAssemblyBeistellteile = useMemo(() => {
    if (quickSearchTokens.length === 0) return byAssemblyBeistellteile;
    const out: typeof byAssemblyBeistellteile = [];
    for (const group of byAssemblyBeistellteile) {
      const asmHay = [
        group.assemblyItem.objekt,
        group.assemblyItem.bauteilnummer,
        group.assemblyItem.bezeichnung1,
        group.assemblyItem.bezeichnung2,
        group.assemblyPathLabel,
      ]
        .join(' ')
        .toLowerCase();
      if (quickSearchTokens.every((t) => asmHay.includes(t))) {
        out.push(group);
        continue;
      }
      const matchingEntries = group.entries.filter((entry) => {
        const buyerName = beistellConfig.buyers.find((b) => b.id === entry.buyerId)?.name ?? '';
        const catName = beistellConfig.categories.find((c) => c.id === entry.categoryId)?.name ?? '';
        const entryHay = [
          asmHay,
          entry.item.objekt,
          entry.item.bauteilnummer,
          entry.item.bezeichnung1,
          entry.item.bezeichnung2,
          entry.item.beschreibung,
          entry.relativePath,
          entry.note,
          buyerName,
          catName,
        ]
          .join(' ')
          .toLowerCase();
        return quickSearchTokens.every((t) => entryHay.includes(t));
      });
      if (matchingEntries.length > 0) {
        out.push({
          ...group,
          entries: matchingEntries,
          totalPieces: roundQty(matchingEntries.reduce((s, e) => s + e.totalAnzahl, 0)),
        });
      }
    }
    return out;
  }, [byAssemblyBeistellteile, quickSearchTokens, beistellConfig.buyers, beistellConfig.categories]);

  const filteredAggregatedFasteners = useMemo(() => {
    if (quickSearchTokens.length === 0) return aggregatedFasteners;
    return aggregatedFasteners.filter((f) => {
      const hay = [
        f.bauteilnummer,
        f.bezeichnung1,
        f.bezeichnung2,
        f.beschreibung,
        f.note,
        ...f.usages.map((u) => `${u.item.objekt} ${u.parentLabel}`),
      ]
        .join(' ')
        .toLowerCase();
      return quickSearchTokens.every((t) => hay.includes(t));
    });
  }, [aggregatedFasteners, quickSearchTokens]);

  const totalBeistellPieces = useMemo(
    () => roundQty(allAggregatedBeistellteile.reduce((acc, a) => acc + a.totalAnzahl, 0)),
    [allAggregatedBeistellteile]
  );

  // --- Beistellteil mutation helpers ---
  const setPartBeistellteil = useCallback(
    (bauteilnummer: string, enabled: boolean) => {
      if (!bauteilnummer) return;
      setBeistellConfig((prev) => {
        const suppliedPN = new Set(prev.suppliedPartNumbers);
        const suppliedPos = new Set(prev.suppliedPositions);
        const excludedPos = new Set(prev.excludedPositions);

        if (enabled) {
          suppliedPN.add(bauteilnummer);
          // Clear any individual position exclusions for this part number
          if (bom) {
            for (const item of bom.items) {
              if (item.bauteilnummer === bauteilnummer) {
                excludedPos.delete(item.id);
              }
            }
          }
        } else {
          suppliedPN.delete(bauteilnummer);
          if (bom) {
            for (const item of bom.items) {
              if (item.bauteilnummer === bauteilnummer) {
                suppliedPos.delete(item.id);
                excludedPos.delete(item.id);
              }
            }
          }
        }

        return {
          ...prev,
          suppliedPartNumbers: Array.from(suppliedPN),
          suppliedPositions: Array.from(suppliedPos),
          excludedPositions: Array.from(excludedPos),
        };
      });
    },
    [bom]
  );

  const setPositionBeistellteil = useCallback((item: BomItem, enabled: boolean) => {
    setBeistellConfig((prev) => {
      const suppliedPos = new Set(prev.suppliedPositions);
      const excludedPos = new Set(prev.excludedPositions);
      const isGlobalPart =
        item.bauteilnummer.length > 0 && prev.suppliedPartNumbers.includes(item.bauteilnummer);

      if (enabled) {
        excludedPos.delete(item.id);
        if (!isGlobalPart) suppliedPos.add(item.id);
      } else {
        suppliedPos.delete(item.id);
        if (isGlobalPart) excludedPos.add(item.id);
      }

      return {
        ...prev,
        suppliedPositions: Array.from(suppliedPos),
        excludedPositions: Array.from(excludedPos),
      };
    });
  }, []);

  const handleToggleBeistellFromTable = useCallback(
    (item: BomItem) => {
      const currentlySelected = isItemBeistellteil(item, beistellConfigRef.current);
      if (beistellAssignScope === 'part' && item.bauteilnummer) {
        setPartBeistellteil(item.bauteilnummer, !currentlySelected);
      } else {
        setPositionBeistellteil(item, !currentlySelected);
      }
    },
    [beistellAssignScope, setPartBeistellteil, setPositionBeistellteil]
  );

  const handleRequestAppendChild = useCallback((parentItem: BomItem) => {
    setAddPositionDialog({ open: true, mode: 'add', parentItem, editingItem: null });
  }, []);

  const handleBatchSetParts = useCallback(
    (
      bauteilnummern: string[],
      enabled: boolean,
      buyerId?: string | null,
      categoryId?: string | null
    ) => {
      setBeistellConfig((prev) => {
        const suppliedPN = new Set(prev.suppliedPartNumbers);
        const suppliedPos = new Set(prev.suppliedPositions);
        const excludedPos = new Set(prev.excludedPositions);
        const nextBuyerAssignments = { ...prev.buyerAssignments };
        const nextCatAssignments = { ...prev.categoryAssignments };
        const targetSet = new Set(bauteilnummern);

        for (const bn of targetSet) {
          if (enabled) {
            suppliedPN.add(bn);
            if (buyerId) nextBuyerAssignments[bn] = buyerId;
            if (categoryId) nextCatAssignments[bn] = categoryId;
          } else {
            suppliedPN.delete(bn);
          }
        }

        if (bom) {
          for (const item of bom.items) {
            if (targetSet.has(item.bauteilnummer)) {
              excludedPos.delete(item.id);
              if (!enabled) suppliedPos.delete(item.id);
            }
          }
        }

        return {
          ...prev,
          suppliedPartNumbers: Array.from(suppliedPN),
          suppliedPositions: Array.from(suppliedPos),
          excludedPositions: Array.from(excludedPos),
          buyerAssignments: nextBuyerAssignments,
          categoryAssignments: nextCatAssignments,
        };
      });
    },
    [bom]
  );

  const handleBatchSetPositions = useCallback(
    (
      items: BomItem[],
      enabled: boolean,
      buyerId?: string | null,
      categoryId?: string | null
    ) => {
      setBeistellConfig((prev) => {
        const suppliedPos = new Set(prev.suppliedPositions);
        const excludedPos = new Set(prev.excludedPositions);
        const nextBuyerAssignments = { ...prev.buyerAssignments };
        const nextCatAssignments = { ...prev.categoryAssignments };

        for (const item of items) {
          const isGlobal =
            item.bauteilnummer.length > 0 && prev.suppliedPartNumbers.includes(item.bauteilnummer);
          if (enabled) {
            excludedPos.delete(item.id);
            if (!isGlobal) suppliedPos.add(item.id);
            if (buyerId) nextBuyerAssignments[item.id] = buyerId;
            if (categoryId) nextCatAssignments[item.id] = categoryId;
          } else {
            suppliedPos.delete(item.id);
            if (isGlobal) excludedPos.add(item.id);
          }
        }

        return {
          ...prev,
          suppliedPositions: Array.from(suppliedPos),
          excludedPositions: Array.from(excludedPos),
          buyerAssignments: nextBuyerAssignments,
          categoryAssignments: nextCatAssignments,
        };
      });
    },
    []
  );

  const handleAssignBuyerKey = useCallback(
    (key: string, buyerId: string | null) => {
      setBeistellConfig((prev) => {
        const next = { ...prev.buyerAssignments };
        if (buyerId) next[key] = buyerId;
        else delete next[key];
        // When updating part-wide (key is a Bauteilnummer, not a position ID), clear stale per-position overrides
        if (bom && !bom.byId[key]) {
          for (const it of bom.items) {
            if (it.bauteilnummer === key && next[it.id] !== undefined) {
              delete next[it.id];
            }
          }
        }
        return { ...prev, buyerAssignments: next };
      });
    },
    [bom]
  );

  const handleAssignBuyerFromTable = useCallback(
    (item: BomItem, buyerId: string | null) => {
      const key = beistellAssignScope === 'part' && item.bauteilnummer ? item.bauteilnummer : item.id;
      setBeistellConfig((prev) => {
        const next = { ...prev.buyerAssignments };
        if (buyerId) next[key] = buyerId;
        else delete next[key];
        // If assigning part-wide, clear position override on this item so part-wide takes effect
        if (key === item.bauteilnummer && next[item.id] !== undefined) {
          delete next[item.id];
        }
        return { ...prev, buyerAssignments: next };
      });
    },
    [beistellAssignScope]
  );

  const handleAddBuyer = useCallback((buyer: Buyer) => {
    setBeistellConfig((prev) => ({ ...prev, buyers: [...prev.buyers, buyer] }));
  }, []);

  const handleUpdateBuyer = useCallback((buyer: Buyer) => {
    setBeistellConfig((prev) => ({
      ...prev,
      buyers: prev.buyers.map((b) => (b.id === buyer.id ? buyer : b)),
    }));
  }, []);

  const handleDeleteBuyer = useCallback((buyerId: string) => {
    setBeistellConfig((prev) => {
      const nextAssignments: Record<string, string> = {};
      for (const [k, v] of Object.entries(prev.buyerAssignments)) {
        if (v !== buyerId) nextAssignments[k] = v;
      }
      return {
        ...prev,
        buyers: prev.buyers.filter((b) => b.id !== buyerId),
        buyerAssignments: nextAssignments,
      };
    });
    setActiveBuyerFilter((prev) => (prev === buyerId ? null : prev));
    setBomBuyerFilter((prev) => (prev === buyerId ? null : prev));
  }, []);

  const handleAssignCategoryKey = useCallback(
    (key: string, categoryId: string | null) => {
      setBeistellConfig((prev) => {
        const next = { ...prev.categoryAssignments };
        if (categoryId) next[key] = categoryId;
        else delete next[key];
        if (bom && !bom.byId[key]) {
          for (const it of bom.items) {
            if (it.bauteilnummer === key && next[it.id] !== undefined) {
              delete next[it.id];
            }
          }
        }
        return { ...prev, categoryAssignments: next };
      });
    },
    [bom]
  );

  const handleAssignCategoryFromTable = useCallback(
    (item: BomItem, categoryId: string | null) => {
      const key = beistellAssignScope === 'part' && item.bauteilnummer ? item.bauteilnummer : item.id;
      setBeistellConfig((prev) => {
        const next = { ...prev.categoryAssignments };
        if (categoryId) next[key] = categoryId;
        else delete next[key];
        if (key === item.bauteilnummer && next[item.id] !== undefined) {
          delete next[item.id];
        }
        return { ...prev, categoryAssignments: next };
      });
    },
    [beistellAssignScope]
  );

  const handleAddCategory = useCallback((category: Category) => {
    setBeistellConfig((prev) => ({ ...prev, categories: [...prev.categories, category] }));
  }, []);

  const handleUpdateCategory = useCallback((category: Category) => {
    setBeistellConfig((prev) => ({
      ...prev,
      categories: prev.categories.map((c) => (c.id === category.id ? category : c)),
    }));
  }, []);

  const handleDeleteCategory = useCallback((categoryId: string) => {
    setBeistellConfig((prev) => {
      const nextAssignments: Record<string, string> = {};
      for (const [k, v] of Object.entries(prev.categoryAssignments)) {
        if (v !== categoryId) nextAssignments[k] = v;
      }
      return {
        ...prev,
        categories: prev.categories.filter((c) => c.id !== categoryId),
        categoryAssignments: nextAssignments,
      };
    });
    setActiveCategoryFilter((prev) => (prev === categoryId ? null : prev));
  }, []);

  const handleAssignAllFastenersToBeistellteile = useCallback(
    (buyerId: string | null, categoryId: string | null) => {
      const partNumbers = filteredAggregatedFasteners
        .map((f) => f.bauteilnummer)
        .filter((bn) => bn.length > 0);
      const noPartItems = filteredAggregatedFasteners
        .filter((f) => !f.bauteilnummer)
        .flatMap((f) => f.usages.map((u) => u.item));

      if (partNumbers.length > 0) {
        handleBatchSetParts(partNumbers, true, buyerId, categoryId);
      }
      if (noPartItems.length > 0) {
        handleBatchSetPositions(noPartItems, true, buyerId, categoryId);
      }
    },
    [filteredAggregatedFasteners, handleBatchSetParts, handleBatchSetPositions]
  );

  const handleRemoveAssemblyEntry = useCallback(
    (entry: AssemblyBeistellEntry) => {
      handleBatchSetPositions(entry.sourceItems, false);
    },
    [handleBatchSetPositions]
  );

  const handleTogglePhantomPart = useCallback((bauteilnummer: string) => {
    if (!bauteilnummer) return;
    setBeistellConfig((prev) => {
      const set = new Set(prev.phantomPartNumbers);
      if (set.has(bauteilnummer)) set.delete(bauteilnummer);
      else set.add(bauteilnummer);
      return { ...prev, phantomPartNumbers: Array.from(set) };
    });
  }, []);

  const handleToggleAllowDoubleCounting = useCallback((allow: boolean) => {
    setBeistellConfig((prev) => ({ ...prev, allowDoubleCounting: allow }));
  }, []);

  const handleRemoveAggregated = useCallback(
    (agg: AggregatedBeistellteil) => {
      if (agg.bauteilnummer) {
        setPartBeistellteil(agg.bauteilnummer, false);
      } else {
        handleBatchSetPositions(
          agg.usages.map((u) => u.item),
          false
        );
      }
    },
    [setPartBeistellteil, handleBatchSetPositions]
  );

  const handleUpdateNote = useCallback(
    (key: string, note: string) => {
      setBeistellConfig((prev) => {
        const next = { ...prev.notes };
        if (note) next[key] = note;
        else delete next[key];
        if (bom && !bom.byId[key]) {
          for (const it of bom.items) {
            if (it.bauteilnummer === key && next[it.id] !== undefined) {
              delete next[it.id];
            }
          }
        }
        return { ...prev, notes: next };
      });
    },
    [bom]
  );

  const handleUpdateNoteFromBomTable = useCallback(
    (item: BomItem, note: string) => {
      const key = beistellAssignScope === 'part' && item.bauteilnummer ? item.bauteilnummer : item.id;
      setBeistellConfig((prev) => {
        const next = { ...prev.notes };
        if (note) next[key] = note;
        else delete next[key];
        // When editing part-wide, clear any stale position override so the part-wide note shows consistently
        if (key === item.bauteilnummer && next[item.id] !== undefined) {
          delete next[item.id];
        }
        return { ...prev, notes: next };
      });
    },
    [beistellAssignScope]
  );

  // --- Filter mutation helpers ---
  const handleSaveFilter = useCallback((filter: SavedFilter) => {
    setSavedFilters((prev) => {
      const exists = prev.some((f) => f.id === filter.id);
      if (exists) {
        return prev.map((f) => (f.id === filter.id ? filter : f));
      }
      return [filter, ...prev];
    });
  }, []);

  const handleToggleFilter = useCallback((id: string) => {
    setSavedFilters((prev) => prev.map((f) => (f.id === id ? { ...f, enabled: !f.enabled } : f)));
  }, []);

  const handleDeleteFilter = useCallback((id: string) => {
    setSavedFilters((prev) => prev.filter((f) => f.id !== id));
  }, []);

  const handleToggleAllFilters = useCallback((enabled: boolean) => {
    setSavedFilters((prev) => prev.map((f) => ({ ...f, enabled })));
  }, []);

  // --- Bearbeitungsmodus (Gesamtstückliste: Menge ändern/zurücksetzen, anhängen, entfernen) ---
  const handleChangeItemQuantity = useCallback((item: BomItem, newQty: number) => {
    const rounded = Math.round(newQty * 10000) / 10000;
    const origQty = item.originalAnzahl ?? item.anzahl;
    setBomEdits((prev) => {
      const nextOverrides = { ...prev.quantityOverrides };
      if (Math.abs(rounded - origQty) < 1e-6) {
        delete nextOverrides[item.id];
      } else {
        nextOverrides[item.id] = rounded;
      }
      return { ...prev, quantityOverrides: nextOverrides };
    });
  }, []);

  const handleResetItemQuantity = useCallback((item: BomItem) => {
    setBomEdits((prev) => {
      if (prev.quantityOverrides[item.id] === undefined) return prev;
      const nextOverrides = { ...prev.quantityOverrides };
      delete nextOverrides[item.id];
      return { ...prev, quantityOverrides: nextOverrides };
    });
  }, []);

  const handleResetAllQuantities = useCallback(() => {
    setBomEdits((prev) => ({ ...prev, quantityOverrides: {} }));
  }, []);

  const handleAddPosition = useCallback(
    (spec: AddedBomItemSpec, markAsBeistellteil: boolean) => {
      setBomEdits((prev) => ({
        ...prev,
        addedItems: [...prev.addedItems, spec],
      }));
      if (spec.parentId) {
        setExpandedIds((prev) => {
          const next = new Set(prev);
          next.add(spec.parentId!);
          return next;
        });
      }
      if (markAsBeistellteil) {
        setBeistellConfig((prev) => {
          const excludedPositions = prev.excludedPositions.filter((id) => id !== spec.id);
          if (spec.bauteilnummer) {
            const set = new Set(prev.suppliedPartNumbers);
            set.add(spec.bauteilnummer);
            return { ...prev, suppliedPartNumbers: Array.from(set), excludedPositions };
          }
          const posSet = new Set(prev.suppliedPositions);
          posSet.add(spec.id);
          return { ...prev, suppliedPositions: Array.from(posSet), excludedPositions };
        });
      }
    },
    []
  );

  const handleRemoveItem = useCallback(
    (item: BomItem) => {
      // If it was added manually in the current working revision (never frozen in any released revision snapshot),
      // drop it cleanly (along with any new children) and compact remaining uncommitted siblings!
      if (item.isManuallyAdded && !releasedItemIds.has(item.id)) {
        if (!rawBom) return;
        const subtreeIds = collectAddedSubtreeIds(bomEdits, item.id);
        const filteredEdits: BomEdits = {
          quantityOverrides: Object.fromEntries(
            Object.entries(bomEdits.quantityOverrides).filter(([k]) => !subtreeIds.has(k))
          ),
          removedItemIds: bomEdits.removedItemIds.filter((id) => !subtreeIds.has(id)),
          addedItems: bomEdits.addedItems.filter((a) => !subtreeIds.has(a.id)),
        };
        const compacted = compactUncommittedAddedSiblings(
          rawBom,
          filteredEdits,
          item.parentId,
          releasedItemIds,
          includeDoc
        );
        setBomEdits(compacted.bomEdits);
        // Purge deleted uncommitted subtree IDs FIRST so compacted siblings or newly added items never inherit ghost metadata
        setBeistellConfig((prev) =>
          remapBeistellConfigIds(purgeBeistellConfigIds(prev, subtreeIds), compacted.idMap)
        );
        setSavedFilters((prev) =>
          remapSavedFilterIds(purgeSavedFilterIds(prev, subtreeIds), compacted.idMap)
        );
        setExpandedIds((prev) =>
          remapExpandedIds(purgeExpandedIds(prev, subtreeIds), compacted.idMap)
        );
        return;
      }
      setBomEdits((prev) => {
        if (prev.removedItemIds.includes(item.id)) return prev;
        return {
          ...prev,
          removedItemIds: [...prev.removedItemIds, item.id],
        };
      });
    },
    [rawBom, bomEdits, releasedItemIds, includeDoc, applyIdRemapToSecondaryState]
  );

  const handleEditNewItem = useCallback((item: BomItem) => {
    setAddPositionDialog({
      open: true,
      mode: 'edit',
      parentItem: null,
      editingItem: item,
    });
  }, []);

  const handleSaveEditedNewItem = useCallback(
    (
      itemId: string,
      patch: {
        bauteilnummer: string;
        anzahl: number;
        bezeichnung1: string;
        bezeichnung2: string;
        beschreibung: string;
      },
      targetParentId: string | null
    ) => {
      if (!rawBom) return;
      const existing = bomEdits.addedItems.find((a) => a.id === itemId);
      if (!existing || releasedItemIds.has(itemId)) return;

      const oldPartNum = existing.bauteilnummer.trim();
      const newPartNum = patch.bauteilnummer.trim();

      let nextEdits = updateAddedBomItem(bomEdits, itemId, patch);
      let idMap: Record<string, string> = {};

      if (targetParentId !== existing.parentId) {
        const moved = moveAddedBomItem(
          rawBom,
          nextEdits,
          itemId,
          targetParentId,
          releasedItemIds,
          includeDoc
        );
        if (moved) {
          nextEdits = moved.bomEdits;
          idMap = moved.idMap;
        }
      }

      setBomEdits(nextEdits);
      applyIdRemapToSecondaryState(idMap);

      if (targetParentId) {
        const expandedTarget = idMap[targetParentId] ?? targetParentId;
        setExpandedIds((prev) => {
          const next = new Set(prev);
          next.add(expandedTarget);
          return next;
        });
      }

      // Migrate part-keyed Beistellteil settings cleanly when part number changes or is cleared
      const finalItemId = idMap[itemId] ?? itemId;
      if (oldPartNum && oldPartNum !== newPartNum && bom) {
        const oldStillUsedElsewhere = bom.items.some(
          (it) =>
            it.id !== itemId &&
            it.removalStatus !== 'strikethrough' &&
            it.bauteilnummer === oldPartNum
        );
        if (newPartNum) {
          if (!oldStillUsedElsewhere) {
            setBeistellConfig((prev) => {
              const nextSupplied = prev.suppliedPartNumbers.map((bn) =>
                bn === oldPartNum ? newPartNum : bn
              );
              const nextPhantoms = prev.phantomPartNumbers.map((bn) =>
                bn === oldPartNum ? newPartNum : bn
              );
              const migrateMap = (m: Record<string, string>) => {
                if (m[oldPartNum] === undefined) return m;
                const copy = { ...m };
                if (copy[newPartNum] === undefined) copy[newPartNum] = copy[oldPartNum];
                delete copy[oldPartNum];
                return copy;
              };
              return {
                ...prev,
                suppliedPartNumbers: Array.from(new Set(nextSupplied)),
                phantomPartNumbers: Array.from(new Set(nextPhantoms)),
                notes: migrateMap(prev.notes),
                buyerAssignments: migrateMap(prev.buyerAssignments),
                categoryAssignments: migrateMap(prev.categoryAssignments),
              };
            });
          }
        } else {
          // Part number cleared: preserve Beistellteil/buyer/category/note as position-keyed on finalItemId
          setBeistellConfig((prev) => {
            const wasSuppliedByPart =
              prev.suppliedPartNumbers.includes(oldPartNum) &&
              !prev.excludedPositions.includes(finalItemId);
            const nextSuppliedPositions = wasSuppliedByPart
              ? Array.from(new Set([...prev.suppliedPositions, finalItemId]))
              : prev.suppliedPositions;
            const nextExcludedPositions = prev.excludedPositions.filter((id) => id !== finalItemId);
            const nextSuppliedPartNumbers = oldStillUsedElsewhere
              ? prev.suppliedPartNumbers
              : prev.suppliedPartNumbers.filter((bn) => bn !== oldPartNum);
            const nextPhantoms = oldStillUsedElsewhere
              ? prev.phantomPartNumbers
              : prev.phantomPartNumbers.filter((bn) => bn !== oldPartNum);
            const migrateToPos = (m: Record<string, string>) => {
              if (m[oldPartNum] === undefined) return m;
              const copy = { ...m };
              if (copy[finalItemId] === undefined) copy[finalItemId] = copy[oldPartNum];
              if (!oldStillUsedElsewhere) delete copy[oldPartNum];
              return copy;
            };
            return {
              ...prev,
              suppliedPartNumbers: nextSuppliedPartNumbers,
              suppliedPositions: nextSuppliedPositions,
              excludedPositions: nextExcludedPositions,
              phantomPartNumbers: nextPhantoms,
              notes: migrateToPos(prev.notes),
              buyerAssignments: migrateToPos(prev.buyerAssignments),
              categoryAssignments: migrateToPos(prev.categoryAssignments),
            };
          });
        }
      }
    },
    [rawBom, bom, bomEdits, releasedItemIds, includeDoc, applyIdRemapToSecondaryState]
  );

  const handleReorderNewItem = useCallback(
    (item: BomItem, direction: 'up' | 'down') => {
      const res = reorderAddedBomItem(bomEdits, item.id, direction, releasedItemIds, includeDoc);
      if (!res) return;
      setBomEdits(res.bomEdits);
      applyIdRemapToSecondaryState(res.idMap);
    },
    [bomEdits, releasedItemIds, includeDoc, applyIdRemapToSecondaryState]
  );

  const handleCompactUncommittedNumbers = useCallback(() => {
    if (!rawBom) return;
    const res = compactAllUncommittedAddedItems(rawBom, bomEdits, releasedItemIds, includeDoc);
    if (Object.keys(res.idMap).length === 0) return;
    setBomEdits(res.bomEdits);
    applyIdRemapToSecondaryState(res.idMap);
  }, [rawBom, bomEdits, releasedItemIds, includeDoc, applyIdRemapToSecondaryState]);

  const handleRestoreItem = useCallback((itemId: string) => {
    setBomEdits((prev) => ({
      ...prev,
      removedItemIds: prev.removedItemIds.filter((id) => id !== itemId),
    }));
  }, []);

  // --- Revisionssystem & Export-Metadaten ---
  const handleUpdateExportMeta = useCallback((patch: Partial<PersistedExportMeta>) => {
    setExportMeta((prev) => {
      const next = { ...prev, ...patch };
      if (patch.authorName !== undefined || patch.orderNumber !== undefined) {
        saveGlobalExportMeta({
          authorName: next.authorName,
          orderNumber: next.orderNumber,
        });
      }
      return next;
    });
  }, []);

  const revSummaryBom = showRevisionModal ? bom : deferredBom;
  const revSummaryConfig = showRevisionModal ? beistellConfig : deferredBeistellConfig;

  const liveRevisionSummary = useMemo(() => {
    if (!revSummaryBom || !baselineSummaryMap) {
      return { totalChanged: 0, addedCount: 0, modifiedCount: 0, removedCount: 0, items: [] };
    }
    return computeLiveRevisionSummaryFromMap(
      revSummaryBom,
      includeDoc,
      revSummaryConfig,
      baselineSummaryMap
    );
  }, [revSummaryBom, includeDoc, revSummaryConfig, baselineSummaryMap]);

  const handleChangeRevisionScheme = useCallback((scheme: RevisionScheme) => {
    setRevisionState((prev) => ({ ...prev, scheme }));
  }, []);

  const handleReleaseInitialRevision = useCallback(
    (initialRev: string, note: string) => {
      if (!bom) return;
      const revCode = initialRev.trim() || (revisionState.scheme === 'alphabetic' ? 'A' : '00');
      const snapshot = createRevisionSnapshot(
        bom,
        includeDoc,
        beistellConfig,
        fastenerConfig,
        bomEdits
      );
      const entry: RevisionEntry = {
        id: `rev_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        revision: revCode,
        createdAt: Date.now(),
        note: note.trim() || 'Erstausgabe',
        snapshot,
      };
      setRevisionState((prev) => {
        const initialLieferNumbering = updateLieferNumberingRegistry(
          prev.lieferNumbering,
          bom,
          beistellConfig,
          includeDoc,
          sortMode === 'numbering' ? 'category_asc' : sortMode,
          false
        );
        return {
          ...prev,
          released: true,
          currentRevision: revCode,
          compareBaselineId: entry.id,
          history: [entry],
          lieferNumbering: initialLieferNumbering,
        };
      });
    },
    [bom, includeDoc, beistellConfig, fastenerConfig, bomEdits, sortMode, revisionState.scheme]
  );

  const handleBumpRevision = useCallback(
    (note: string) => {
      if (!bom) return;
      const currentSnapshot = createRevisionSnapshot(
        bom,
        includeDoc,
        beistellConfig,
        fastenerConfig,
        bomEdits
      );
      const lieferSort = sortMode === 'numbering' ? 'category_asc' : sortMode;
      setRevisionState((prev) => {
        if (!prev.released) return prev;
        const nextRev = getNextRevisionCode(prev.currentRevision, prev.scheme);
        const latestEntry = prev.history[prev.history.length - 1] ?? null;
        const currentRevAlreadyInHistory =
          latestEntry !== null && latestEntry.revision === prev.currentRevision;

        const hasChangesSinceLatest = latestEntry
          ? computeLiveRevisionSummary(bom, includeDoc, beistellConfig, latestEntry.snapshot)
              .totalChanged > 0
          : true;

        const updatedLieferNumbering = updateLieferNumberingRegistry(
          prev.lieferNumbering,
          bom,
          beistellConfig,
          includeDoc,
          lieferSort,
          false
        );

        if (!currentRevAlreadyInHistory && prev.currentRevision.trim()) {
          // Workflow B: user previously bumped e.g. 00 -> 01, then edited, now bumps 01 -> 02.
          // Freeze current edited state as the completed revision (01) and default comparison baseline to the next-lower revision (01).
          const frozenCurrent: RevisionEntry = {
            id: `rev_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            revision: prev.currentRevision.trim(),
            createdAt: Date.now(),
            note: note.trim(),
            snapshot: currentSnapshot,
          };
          const nextHistory = [...prev.history, frozenCurrent];
          const nextBaseline = findNextLowerRevisionEntry(nextHistory, nextRev) ?? frozenCurrent;
          return {
            ...prev,
            currentRevision: nextRev,
            compareBaselineId: nextBaseline.id,
            history: nextHistory,
            lieferNumbering: updatedLieferNumbering,
          };
        }

        if (hasChangesSinceLatest) {
          // Workflow A: user edited first while on Rev00, then clicks bump -> Rev01.
          // Record Rev01 snapshot in history, and set compareBaselineId to the next-lower revision (Rev00) so exporting Rev01 highlights these changes!
          const newEntry: RevisionEntry = {
            id: `rev_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            revision: nextRev,
            createdAt: Date.now(),
            note: note.trim(),
            snapshot: currentSnapshot,
          };
          const nextHistory = [...prev.history, newEntry];
          const nextBaseline =
            findNextLowerRevisionEntry(nextHistory, nextRev) ?? latestEntry ?? newEntry;
          return {
            ...prev,
            currentRevision: nextRev,
            compareBaselineId: nextBaseline.id,
            history: nextHistory,
            lieferNumbering: updatedLieferNumbering,
          };
        }

        // No changes yet since latest entry: advance label to nextRev and compare upcoming edits against the next-lower revision.
        const nextBaseline = findNextLowerRevisionEntry(prev.history, nextRev) ?? latestEntry;
        return {
          ...prev,
          currentRevision: nextRev,
          compareBaselineId: nextBaseline ? nextBaseline.id : prev.compareBaselineId,
          lieferNumbering: updatedLieferNumbering,
        };
      });
    },
    [bom, includeDoc, beistellConfig, fastenerConfig, bomEdits, sortMode]
  );

  const handleManualOverrideRevision = useCallback((manualRev: string) => {
    const clean = manualRev.trim();
    if (!clean) return;
    setRevisionState((prev) => {
      const lowerBaseline = findNextLowerRevisionEntry(prev.history, clean);
      return {
        ...prev,
        currentRevision: clean,
        compareBaselineId: lowerBaseline ? lowerBaseline.id : prev.compareBaselineId,
      };
    });
  }, []);

  const handleSelectCompareBaseline = useCallback((entryId: string) => {
    setRevisionState((prev) => ({
      ...prev,
      compareBaselineId: entryId,
    }));
  }, []);

  const handleFreezeCurrentAsBaseline = useCallback(() => {
    if (!bom) return;
    const currentSnapshot = createRevisionSnapshot(
      bom,
      includeDoc,
      beistellConfig,
      fastenerConfig,
      bomEdits
    );
    const lieferSort = sortMode === 'numbering' ? 'category_asc' : sortMode;
    setRevisionState((prev) => {
      const revLabel =
        prev.currentRevision.trim() || (prev.scheme === 'alphabetic' ? 'A' : '00');
      const entry: RevisionEntry = {
        id: `rev_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        revision: revLabel,
        createdAt: Date.now(),
        note: 'Stand als neue Vergleichsbasis übernommen',
        snapshot: currentSnapshot,
      };
      const updatedLieferNumbering = updateLieferNumberingRegistry(
        prev.lieferNumbering,
        bom,
        beistellConfig,
        includeDoc,
        lieferSort,
        false
      );
      return {
        ...prev,
        released: true,
        currentRevision: revLabel,
        compareBaselineId: entry.id,
        history: [...prev.history, entry],
        lieferNumbering: updatedLieferNumbering,
      };
    });
  }, [bom, includeDoc, beistellConfig, fastenerConfig, bomEdits, sortMode]);

  const handleResetRevisionSystem = useCallback(() => {
    setRevisionState(createInitialRevisionState());
  }, []);

  // --- PDF & Excel export ---
  const buildExportContext = useCallback(() => {
    if (!bom) return null;
    return {
      bom,
      beistellConfig,
      fastenerConfig,
      includeDoc,
      savedFilters,
      quickSearch,
      onlyBeistellteile,
      bomBuyerFilter,
      sortMode,
      currentDepthSlider: clampedDepthSlider,
      expandedIds,
      revisionState,
    };
  }, [
    bom,
    beistellConfig,
    fastenerConfig,
    includeDoc,
    savedFilters,
    quickSearch,
    onlyBeistellteile,
    bomBuyerFilter,
    sortMode,
    clampedDepthSlider,
    expandedIds,
    revisionState,
  ]);

  const handleExportPdf = useCallback(
    (options: PdfExportOptions) => {
      const ctx = buildExportContext();
      if (!ctx) return;
      generateSupplierPdf(options, ctx);
    },
    [buildExportContext]
  );

  const handleExportExcel = useCallback(
    async (options: PdfExportOptions) => {
      const ctx = buildExportContext();
      if (!ctx) return;
      await generateSupplierExcel(options, ctx);
    },
    [buildExportContext]
  );

  const activeFilters = useMemo(() => savedFilters.filter((f) => f.enabled), [savedFilters]);

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="brand-group">
          <StagLogo3D height={36} />
          <div className="brand-divider" />
          <img
            src={inventorLogoUrl}
            alt="Autodesk Inventor"
            className="inventor-header-logo"
            title="Autodesk Inventor Stücklisten-Integration"
          />
          <div style={{ minWidth: 0 }}>
            <h1 className="brand-title">Stücklisten-Manager</h1>
            <p className="brand-subtitle">
              {bom
                ? `${bom.fileName} · Blatt „${bom.sheetName}“ · ${bom.stats.totalRows} Positionen${configSourceNotice ? ` · ${configSourceNotice}` : ''}`
                : 'Hierarchische Inventor Stücklisten, Beistellteile & Export'}
            </p>
          </div>
        </div>

        {bom && (
          <div className="header-center-zone">
            <button
              type="button"
              className={`revision-header-btn ${
                !revisionState.released
                  ? 'draft'
                  : liveRevisionSummary.totalChanged > 0
                    ? 'has-changes'
                    : 'released'
              }`}
              onClick={() => setShowRevisionModal(true)}
              title="Revisionsmenü öffnen (Erstausgabe freigeben, Revision erhöhen, Änderungen verfolgen)"
            >
              <GitBranch size={15} />
              <span>
                {revisionState.released
                  ? `Revision: ${formatRevisionDisplay(revisionState.currentRevision)}`
                  : 'Revision: Entwurf'}
              </span>
              {revisionState.released && liveRevisionSummary.totalChanged > 0 && (
                <span className="revision-diff-pill">
                  {liveRevisionSummary.totalChanged} Änd.
                </span>
              )}
            </button>
            <button
              type="button"
              className={`edit-mode-icon-btn ${editMode ? 'active' : ''}`}
              onClick={() => {
                setEditMode((prev) => {
                  const next = !prev;
                  if (next && activeTab !== 'bom' && activeTab !== 'beistell_aggregated') {
                    setActiveTab('bom');
                  }
                  return next;
                });
              }}
              aria-pressed={editMode}
              aria-label={editMode ? 'Bearbeitungsmodus beenden' : 'Bearbeitungsmodus aktivieren'}
              title={
                editMode
                  ? 'Bearbeitungsmodus aktiv (Klicken zum Beenden)'
                  : 'Bearbeitungsmodus aktivieren (Stückliste bearbeiten oder Lieferabstimmungs-Pos.-Nummern anpassen)'
              }
            >
              <Pencil size={15} />
            </button>
          </div>
        )}

        {bom && (
          <div className="header-actions">
            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              style={{ display: 'none' }}
              onChange={(e) => {
                if (e.target.files?.[0]) handleFileSelected(e.target.files[0]);
                e.target.value = '';
              }}
            />
            <input
              ref={configInputRef}
              type="file"
              accept=".json"
              style={{ display: 'none' }}
              onChange={(e) => {
                if (e.target.files?.[0]) handleImportConfigJson(e.target.files[0]);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              className="btn btn-dark-ghost btn-sm"
              title="Konfiguration speichern (Wunschordner, Auto-Sync, Global oder in Quellexcel einbetten)"
              onClick={() => setShowConfigModal(true)}
            >
              {autoSyncEnabled && (linkedJsonTarget || linkedExcelTarget) ? (
                <RefreshCw size={14} color="#4ade80" />
              ) : (
                <Save size={14} />
              )}
              Konfiguration
              {(linkedJsonTarget || linkedExcelTarget) && autoSyncEnabled && (
                <span
                  style={{
                    fontSize: 10.5,
                    fontWeight: 700,
                    padding: '1px 6px',
                    borderRadius: 999,
                    background:
                      syncStatus === 'error'
                        ? '#ef4444'
                        : syncStatus === 'saving'
                          ? '#f59e0b'
                          : '#16a34a',
                    color: '#fff',
                  }}
                >
                  {syncStatus === 'saving'
                    ? 'Sync…'
                    : syncStatus === 'error'
                      ? 'Fehler'
                      : 'Auto-Sync'}
                </span>
              )}
              {configScope === 'global' && (
                <span
                  style={{
                    fontSize: 10.5,
                    fontWeight: 600,
                    padding: '1px 6px',
                    borderRadius: 999,
                    background: '#0d9488',
                    color: '#fff',
                  }}
                >
                  Global
                </span>
              )}
            </button>
            <button
              type="button"
              className="btn btn-dark-ghost btn-sm"
              onClick={() => void handleOpenExcelFileInteractive()}
            >
              <Upload size={14} />
              Neue Stückliste
            </button>
            <button
              type="button"
              className="btn btn-dark-ghost btn-sm"
              onClick={() => setPdfModalPreset('lieferabstimmung')}
              title="Einzelteile ohne Baugruppen getrennt nach Lieferanten als PDF oder Excel exportieren"
            >
              <FileDown size={14} />
              Lieferabstimmung
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() =>
                setPdfModalPreset(activeTab === 'fasteners' ? 'fasteners' : 'bandhersteller')
              }
            >
              <FileDown size={15} />
              Export (PDF / Excel)
            </button>
          </div>
        )}
      </header>

      {!bom ? (
        <UploadScreen
          onFileSelected={handleFileSelected}
          onOpenFileInteractive={
            supportsOpenFilePicker()
              ? () => void handleOpenExcelFileInteractive(pendingContainerLaunch?.containerId)
              : undefined
          }
          onLoadDemo={handleLoadDemo}
          errorMessage={errorMessage}
          pendingContainerLaunch={pendingContainerLaunch}
          onOpenPendingContainer={() => void handleOpenPendingContainer()}
          onDismissPendingContainer={() => {
            pendingContainerHandleRef.current = null;
            setPendingContainerLaunch(null);
          }}
        />
      ) : (
        <main className="workspace">
          {/* View Tabs + Stats */}
          <div className="tabs-bar">
            <div className="view-tabs" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'bom'}
                className={`view-tab ${activeTab === 'bom' ? 'active' : ''}`}
                onClick={() => setActiveTab('bom')}
              >
                <ListTree size={15} />
                Gesamtstückliste
                <span className="badge-count subtle">{visibility.directMatchCount}</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'beistell_aggregated'}
                className={`view-tab amber-tab ${activeTab === 'beistell_aggregated' ? 'active' : ''}`}
                onClick={() => setActiveTab('beistell_aggregated')}
              >
                <TableProperties size={15} />
                Beistellteile – Gesamtübersicht
                <span className="badge-count amber">{allAggregatedBeistellteile.length}</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'beistell_by_assembly'}
                className={`view-tab amber-tab ${activeTab === 'beistell_by_assembly' ? 'active' : ''}`}
                onClick={() => setActiveTab('beistell_by_assembly')}
              >
                <FolderKanban size={15} />
                Beistellteile – Nach Baugruppen
                <span className="badge-count amber">{byAssemblyBeistellteile.length}</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'fasteners'}
                className={`view-tab teal-tab ${activeTab === 'fasteners' ? 'active' : ''}`}
                onClick={() => setActiveTab('fasteners')}
              >
                <Wrench size={15} />
                Befestigungsmaterial
                <span className="badge-count teal">{aggregatedFasteners.length}</span>
              </button>
            </div>

            <div className="stats-strip">
              <span className="stat-pill">
                Artikel-Pos.: <strong>{bom.stats.artikelRows}</strong>
              </span>
              <span className="stat-pill">
                DOC-Pos.: <strong>{bom.stats.docRows}</strong>
              </span>
              <span className="stat-pill amber">
                Beistellteile: <strong>{allAggregatedBeistellteile.length}</strong> Artikel ·{' '}
                <strong>{formatQty(totalBeistellPieces)}</strong> Stk
              </span>
            </div>
          </div>

          {/* Control Toolbar */}
          <div className="toolbar-card">
            <div className="toolbar-row">
              {activeTab === 'bom' && (
                <>
                  <div className="depth-slider-box">
                    <label htmlFor="depth-slider">Aufklapp-Tiefe:</label>
                    <input
                      id="depth-slider"
                      type="range"
                      min={1}
                      max={maxSliderDepth}
                      step={1}
                      value={clampedDepthSlider}
                      onChange={(e) => handleDepthSliderChange(Number(e.target.value))}
                      disabled={autoExpandForSearch}
                      title="Schieben Sie den Regler von Ebene 1 bis zur maximalen Tiefe"
                    />
                    <span className="depth-value-pill">
                      {autoExpandForSearch
                        ? 'Auto'
                        : `${clampedDepthSlider} / ${maxSliderDepth}`}
                    </span>
                  </div>
                  <div className="toolbar-divider" />
                </>
              )}

              <div
                className="control-group"
                title="Gilt für Beistellteile, Befestigungsmaterial und Lieferabstimmung – die Gesamtstückliste bleibt immer nach Nummerierung sortiert."
              >
                <ArrowUpDown size={14} color="#64748b" />
                <label htmlFor="sort-select">Sortierung (Listen):</label>
                <select
                  id="sort-select"
                  className="select-input"
                  value={sortMode}
                  onChange={(e) => setSortMode(e.target.value as SortMode)}
                >
                  <option value="numbering">Nummerierung (aufsteigend)</option>
                  <option value="numbering_desc">Nummerierung (absteigend)</option>
                  <option value="alpha_asc">Bezeichnung 1 (A–Z)</option>
                  <option value="alpha_desc">Bezeichnung 1 (Z–A)</option>
                  <option value="bez2_asc">Bezeichnung 2 (A–Z)</option>
                  <option value="bez2_desc">Bezeichnung 2 (Z–A)</option>
                  <option value="beschr_asc">Beschreibung (A–Z)</option>
                  <option value="beschr_desc">Beschreibung (Z–A)</option>
                  <option value="category_asc">Kategorie (A–Z)</option>
                  <option value="category_desc">Kategorie (Z–A)</option>
                  <option value="buyer_asc">Einkäufer (A–Z)</option>
                  <option value="buyer_desc">Einkäufer (Z–A)</option>
                  <option value="qty_desc">Gesamtmenge (absteigend)</option>
                  <option value="qty_asc">Gesamtmenge (aufsteigend)</option>
                  <option value="qty_bg_desc">Menge / BG (absteigend)</option>
                  <option value="qty_bg_asc">Menge / BG (aufsteigend)</option>
                  <option value="partnumber_asc">Artikelnummer (aufsteigend)</option>
                  <option value="partnumber_desc">Artikelnummer (absteigend)</option>
                </select>
              </div>

              <label
                className={`checkbox-pill ${includeDoc ? 'checked' : ''}`}
                title="Standardmäßig ausgeblendet: Nur Positionen mit Artikelnummern sind normalerweise relevant."
              >
                <input
                  type="checkbox"
                  checked={includeDoc}
                  onChange={(e) => setIncludeDoc(e.target.checked)}
                />
                <span>DOC-Nummern einbeziehen ({bom.stats.docRows})</span>
              </label>

              <div style={{ flex: 1 }} />

              <button
                type="button"
                className="btn"
                onClick={() => setShowFilterModal(true)}
              >
                <Filter size={15} color="#00918e" />
                Filter
                {activeFilters.length > 0 && (
                  <span className="badge-count">{activeFilters.length}</span>
                )}
              </button>

              <button
                type="button"
                className="btn"
                onClick={() => setShowBuyerModal(true)}
                title="Einkäufer / Beschaffungszuständigkeiten definieren"
              >
                <Users size={15} color="#00918e" />
                Einkäufer
                <span className="badge-count subtle">{beistellConfig.buyers.length}</span>
              </button>

              <button
                type="button"
                className="btn"
                onClick={() => setShowCategoryModal(true)}
                title="Kategorien für Beistellteile definieren (z.B. EMSR-Technik, Bandzubehör)"
              >
                <Tags size={15} color="#7c3aed" />
                Kategorien
                <span className="badge-count subtle">{beistellConfig.categories.length}</span>
              </button>

              <button
                type="button"
                className="btn btn-amber"
                onClick={() => setShowBeistellModal(true)}
              >
                <PackageCheck size={15} />
                Beistellteile definieren
                {allAggregatedBeistellteile.length > 0 && (
                  <span
                    className="badge-count"
                    style={{ background: 'rgba(255,255,255,0.26)', color: '#fff' }}
                  >
                    {allAggregatedBeistellteile.length}
                  </span>
                )}
              </button>
            </div>

            <div className="toolbar-row">
              <div className="search-box">
                <Search size={15} />
                <input
                  type="text"
                  className="text-input"
                  placeholder="Schnellsuche (Objekt, Art.nr., Bezeichnung, Hinweis)..."
                  value={quickSearch}
                  onChange={(e) => setQuickSearch(e.target.value)}
                />
                {quickSearch && (
                  <button
                    type="button"
                    className="search-clear-btn"
                    onClick={() => setQuickSearch('')}
                    aria-label="Suche leeren"
                  >
                    <X size={14} />
                  </button>
                )}
              </div>

              {activeTab === 'bom' && (
                <>
                  <label
                    className={`checkbox-pill ${onlyBeistellteile ? 'checked-amber' : ''}`}
                  >
                    <input
                      type="checkbox"
                      checked={onlyBeistellteile}
                      onChange={(e) => setOnlyBeistellteile(e.target.checked)}
                    />
                    <span>Nur Beistellteile & Baugruppenpfad</span>
                  </label>

                  <div className="control-group">
                    <label
                      htmlFor="bom-buyer-filter"
                      style={{ fontWeight: 500, color: 'var(--ink-muted)' }}
                    >
                      Lieferant:
                    </label>
                    <select
                      id="bom-buyer-filter"
                      className="select-input"
                      style={{ fontSize: 12, padding: '5px 8px' }}
                      value={bomBuyerFilter || ''}
                      onChange={(e) => setBomBuyerFilter(e.target.value || null)}
                      title="Stückliste nach zugewiesenem Lieferanten / Einkäufer filtern"
                    >
                      <option value="">Alle (kein Filter)</option>
                      {beistellConfig.buyers.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name}
                        </option>
                      ))}
                      <option value={UNASSIGNED_BUYER_ID}>Nicht zugewiesen</option>
                    </select>
                  </div>

                  <div style={{ flex: 1 }} />

                  <div className="control-group">
                    <label
                      htmlFor="assign-scope"
                      style={{ fontWeight: 500, color: 'var(--ink-muted)' }}
                    >
                      Beistell-Klick:
                    </label>
                    <select
                      id="assign-scope"
                      className="select-input"
                      style={{ fontSize: 12, padding: '5px 8px' }}
                      value={beistellAssignScope}
                      onChange={(e) =>
                        setBeistellAssignScope(e.target.value as 'part' | 'position')
                      }
                    >
                      <option value="part">Artikelweit (alle Vorkommen)</option>
                      <option value="position">Nur einzelne Position</option>
                    </select>
                  </div>
                </>
              )}
            </div>

            {activeFilters.length > 0 && (
              <div className="active-filters-strip">
                <span style={{ fontWeight: 600, color: 'var(--ink-secondary)' }}>
                  Aktive Filter:
                </span>
                {activeFilters.map((f) => (
                  <span key={f.id} className="filter-chip">
                    <span>{f.name}</span>
                    <button
                      type="button"
                      title="Filter deaktivieren"
                      onClick={() => handleToggleFilter(f.id)}
                    >
                      <X size={13} />
                    </button>
                  </span>
                ))}
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => handleToggleAllFilters(false)}
                >
                  Alle deaktivieren
                </button>
              </div>
            )}
          </div>

          {/* Active View Content */}
          {activeTab === 'bom' && (
            <>
              {editMode && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div className="edit-mode-banner">
                    <div className="edit-mode-banner-left">
                      <Pencil size={15} />
                      <strong>Bearbeitungsmodus aktiv:</strong>
                      <span>
                        Mengen anpassen, Positionen anhängen/entfernen; neu erstellte Positionen
                        dieser Revision lassen sich umbenennen, umsortieren (▲▼) und verschieben.
                      </span>
                    </div>
                    <div className="edit-mode-banner-actions">
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() =>
                          setAddPositionDialog({
                            open: true,
                            mode: 'add',
                            parentItem: null,
                            editingItem: null,
                          })
                        }
                      >
                        <Plus size={14} />
                        Position hinten anhängen (Ebene 1)
                      </button>
                      {hasCompactableNewItemNumbers && (
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={handleCompactUncommittedNumbers}
                          title="Nummeriert neu erstellte Artikel dieser Revision lückenlos ab der nächsten freien Nummer (z.B. 135 → 33)"
                        >
                          <RotateCcw size={13} />
                          Nummern neuer Artikel korrigieren
                        </button>
                      )}
                      {Object.keys(bomEdits.quantityOverrides).length > 0 && (
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={handleResetAllQuantities}
                          title="Alle manuell geänderten Mengen auf die ursprünglich importierten Excel-Werte zurücksetzen"
                        >
                          <RotateCcw size={13} />
                          Alle Mengen zurücksetzen ({Object.keys(bomEdits.quantityOverrides).length})
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => setEditMode(false)}
                      >
                        Beenden
                      </button>
                    </div>
                  </div>
                  {removedItemsOverview.length > 0 && (
                    <div className="removed-restore-bar">
                      <strong>Entfernte Positionen ({removedItemsOverview.length}):</strong>
                      {removedItemsOverview.map((rm) => (
                        <button
                          key={rm.id}
                          type="button"
                          className="removed-restore-chip"
                          onClick={() => handleRestoreItem(rm.id)}
                          title={`Position ${rm.objekt} (${rm.bezeichnung1 || rm.bauteilnummer}) wiederherstellen`}
                        >
                          <Undo2 size={11} />
                          <span>
                            {rm.objekt}
                            {rm.bauteilnummer ? ` · ${rm.bauteilnummer}` : ''}
                            {rm.bezeichnung1 ? ` (${rm.bezeichnung1})` : ''}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <BomTreeTable
                rows={flattenedRows}
                beistellConfig={beistellConfig}
                partOccurrenceCounts={partOccurrenceCounts}
                beistellAssignScope={beistellAssignScope}
                onToggleExpand={handleToggleExpand}
                onToggleBeistellteil={handleToggleBeistellFromTable}
                onTogglePhantomPart={handleTogglePhantomPart}
                onAssignBuyer={handleAssignBuyerFromTable}
                onAssignCategory={handleAssignCategoryFromTable}
                onUpdateItemNote={handleUpdateNoteFromBomTable}
                extraHeaders={bom.extraHeaders}
                editMode={editMode}
                editableNewItemIds={editableNewItemIds}
                canMoveUpIds={canMoveUpIds}
                canMoveDownIds={canMoveDownIds}
                onChangeItemQuantity={handleChangeItemQuantity}
                onResetItemQuantity={handleResetItemQuantity}
                onRequestAppendChild={handleRequestAppendChild}
                onEditNewItem={handleEditNewItem}
                onReorderNewItem={handleReorderNewItem}
                onRemoveItem={handleRemoveItem}
                onRestoreItem={handleRestoreItem}
              />
            </>
          )}

          {activeTab === 'beistell_aggregated' && (
            <BeistellAggregatedView
              items={filteredAggregatedBeistellteile}
              allItemsForCounts={allAggregatedBeistellteile}
              buyers={beistellConfig.buyers}
              categories={beistellConfig.categories}
              activeBuyerFilter={activeBuyerFilter}
              activeCategoryFilter={activeCategoryFilter}
              sortMode={sortMode}
              onChangeSortMode={setSortMode}
              onChangeBuyerFilter={setActiveBuyerFilter}
              onChangeCategoryFilter={setActiveCategoryFilter}
              onAssignBuyer={handleAssignBuyerKey}
              onAssignCategory={handleAssignCategoryKey}
              onTogglePhantomPart={handleTogglePhantomPart}
              allowDoubleCounting={Boolean(beistellConfig.allowDoubleCounting)}
              onToggleAllowDoubleCounting={handleToggleAllowDoubleCounting}
              showInstallationLocation={showInstallationLocation}
              onToggleShowInstallationLocation={handleToggleShowInstallationLocation}
              editMode={editMode}
              onExitEditMode={() => setEditMode(false)}
              lieferPosMap={liveSupplierLieferData.posMap}
              duplicatePosCounts={liveSupplierLieferData.duplicateCounts}
              onChangeLieferPosNumber={handleChangeLieferPosNumber}
              affectedAssembliesCount={filteredByAssemblyBeistellteile.length}
              onUpdateNote={handleUpdateNote}
              onRemoveAggregated={handleRemoveAggregated}
              onOpenBeistellModal={() => setShowBeistellModal(true)}
              onOpenBuyerManager={() => setShowBuyerModal(true)}
              onOpenCategoryManager={() => setShowCategoryModal(true)}
            />
          )}

          {activeTab === 'beistell_by_assembly' && (
            <BeistellByAssemblyView
              groups={filteredByAssemblyBeistellteile}
              hasAnyBeistellteile={allAggregatedBeistellteile.length > 0}
              buyers={beistellConfig.buyers}
              categories={beistellConfig.categories}
              activeBuyerFilter={activeBuyerFilter}
              activeCategoryFilter={activeCategoryFilter}
              sortMode={sortMode}
              onChangeSortMode={setSortMode}
              onChangeBuyerFilter={setActiveBuyerFilter}
              onChangeCategoryFilter={setActiveCategoryFilter}
              summaryLevel={byAssemblySummaryLevel}
              maxSummaryLevel={maxSliderDepth}
              onChangeSummaryLevel={setByAssemblySummaryLevel}
              onAssignBuyer={handleAssignBuyerKey}
              onAssignCategory={handleAssignCategoryKey}
              onUpdateNote={handleUpdateNote}
              onTogglePhantomPart={handleTogglePhantomPart}
              allowDoubleCounting={Boolean(beistellConfig.allowDoubleCounting)}
              onToggleAllowDoubleCounting={handleToggleAllowDoubleCounting}
              showInstallationLocation={showInstallationLocation}
              onToggleShowInstallationLocation={handleToggleShowInstallationLocation}
              onRemoveEntry={handleRemoveAssemblyEntry}
              onOpenBeistellModal={() => setShowBeistellModal(true)}
              onOpenBuyerManager={() => setShowBuyerModal(true)}
              onOpenCategoryManager={() => setShowCategoryModal(true)}
            />
          )}

          {activeTab === 'fasteners' && (
            <FastenersView
              items={filteredAggregatedFasteners}
              fastenerConfig={fastenerConfig}
              buyers={beistellConfig.buyers}
              categories={beistellConfig.categories}
              sortMode={sortMode}
              onChangeSortMode={setSortMode}
              onChangeScopeMode={(mode) =>
                setFastenerConfig((prev) => ({ ...prev, scopeMode: mode }))
              }
              onRemoveKeyword={(kw) =>
                setFastenerConfig((prev) => ({
                  ...prev,
                  keywords: prev.keywords.filter((k) => k !== kw),
                }))
              }
              showInstallationLocation={showInstallationLocation}
              onToggleShowInstallationLocation={handleToggleShowInstallationLocation}
              onOpenFilterModal={() => setShowFastenerModal(true)}
              onExportFastenersPdf={() => setPdfModalPreset('fasteners')}
              onUpdateNote={handleUpdateNote}
              onAssignAllToBeistellteile={handleAssignAllFastenersToBeistellteile}
            />
          )}
        </main>
      )}

      {/* Modals */}
      {bom && showFilterModal && (
        <FilterModal
          bom={bom}
          includeDoc={includeDoc}
          savedFilters={savedFilters}
          onSaveFilter={handleSaveFilter}
          onToggleFilter={handleToggleFilter}
          onDeleteFilter={handleDeleteFilter}
          onToggleAllFilters={handleToggleAllFilters}
          onClose={() => setShowFilterModal(false)}
        />
      )}

      {bom && showBeistellModal && (
        <BeistellModal
          bom={bom}
          includeDoc={includeDoc}
          beistellConfig={beistellConfig}
          onSetPartBeistellteil={setPartBeistellteil}
          onSetPositionBeistellteil={setPositionBeistellteil}
          onBatchSetParts={handleBatchSetParts}
          onBatchSetPositions={handleBatchSetPositions}
          onAssignBuyer={handleAssignBuyerKey}
          onAssignCategory={handleAssignCategoryKey}
          onTogglePhantomPart={handleTogglePhantomPart}
          onUpdateNote={handleUpdateNote}
          onOpenBuyerManager={() => setShowBuyerModal(true)}
          onOpenCategoryManager={() => setShowCategoryModal(true)}
          onClearAll={() =>
            setBeistellConfig((prev) => ({
              ...prev,
              suppliedPartNumbers: [],
              suppliedPositions: [],
              excludedPositions: [],
            }))
          }
          onClose={() => setShowBeistellModal(false)}
        />
      )}

      {bom && showBuyerModal && (
        <BuyerManagerModal
          buyers={beistellConfig.buyers}
          assignmentCounts={buyerAssignmentCounts}
          onAddBuyer={handleAddBuyer}
          onUpdateBuyer={handleUpdateBuyer}
          onDeleteBuyer={handleDeleteBuyer}
          onClose={() => setShowBuyerModal(false)}
        />
      )}

      {bom && showCategoryModal && (
        <CategoryManagerModal
          categories={beistellConfig.categories}
          assignmentCounts={categoryAssignmentCounts}
          onAddCategory={handleAddCategory}
          onUpdateCategory={handleUpdateCategory}
          onDeleteCategory={handleDeleteCategory}
          onClose={() => setShowCategoryModal(false)}
        />
      )}

      {bom && showFastenerModal && (
        <FastenerFilterModal
          bom={bom}
          includeDoc={includeDoc}
          fastenerConfig={fastenerConfig}
          onChangeConfig={setFastenerConfig}
          onClose={() => setShowFastenerModal(false)}
        />
      )}

      {bom && showConfigModal && (
        <ConfigManagerModal
          currentFileName={bom.fileName}
          hasSourceExcelBuffer={hasSourceExcelBuffer}
          configScope={configScope}
          hasGlobalProfileInBrowser={loadGlobalProjectState() !== null}
          autoSyncEnabled={autoSyncEnabled}
          linkedJsonTarget={linkedJsonTarget}
          linkedExcelTarget={linkedExcelTarget}
          syncStatus={syncStatus}
          lastSyncedTime={lastSyncedTime}
          syncError={syncError}
          suggestedJsonFileName={getSuggestedConfigFileName(
            buildCurrentPersistedState() ?? {
              version: 1,
              scope: configScope,
              fileName: bom.fileName,
              includeDoc,
              savedFilters,
              beistellConfig,
              fastenerConfig,
              updatedAt: Date.now(),
            }
          )}
          onChangeScope={(nextScope) => {
            setConfigScope(nextScope);
            savePreferredScope(nextScope);
          }}
          onToggleAutoSync={setAutoSyncEnabled}
          onPickJsonDirectoryAndSave={handlePickJsonDirectoryAndSave}
          onPickJsonFileAndSave={handlePickJsonFileAndSave}
          onSaveJsonNow={() => syncToLinkedHandles({ json: true })}
          onDownloadJsonFallback={(fn) => {
            const snap = buildCurrentPersistedState();
            if (snap) downloadConfigJsonFallback(snap, fn);
          }}
          onUnlinkJson={() => {
            linkedJsonHandleRef.current = null;
            setLinkedJsonTarget(null);
          }}
          onPickExcelAndEmbedSave={handlePickExcelAndEmbedSave}
          onSaveExcelNow={() => syncToLinkedHandles({ excel: true })}
          onDownloadEmbeddedExcelFallback={handleDownloadEmbeddedExcelFallback}
          onUnlinkExcel={() => {
            linkedExcelHandleRef.current = null;
            setLinkedExcelTarget(null);
          }}
          onLoadJsonConfigFile={handleLoadJsonConfigInteractive}
          onApplyGlobalProfile={handleApplyGlobalProfile}
          onClose={() => setShowConfigModal(false)}
        />
      )}

      {bom && showRevisionModal && (
        <RevisionModal
          revisionState={revisionState}
          changeSummary={liveRevisionSummary}
          onChangeScheme={handleChangeRevisionScheme}
          onReleaseInitial={handleReleaseInitialRevision}
          onBumpRevision={handleBumpRevision}
          onManualOverrideRevision={handleManualOverrideRevision}
          onSelectCompareBaseline={handleSelectCompareBaseline}
          onFreezeCurrentAsBaseline={handleFreezeCurrentAsBaseline}
          onResetRevisionSystem={handleResetRevisionSystem}
          onClose={() => setShowRevisionModal(false)}
        />
      )}

      {rawBom && bom && addPositionDialog.open && (
        <AddBomPositionModal
          mode={addPositionDialog.mode}
          nextObjekt={getNextAppendObjekt(
            rawBom,
            bomEdits,
            addPositionDialog.parentItem?.id ?? null,
            includeDoc
          )}
          parentItem={addPositionDialog.parentItem}
          editingItem={addPositionDialog.editingItem}
          availableParents={(() => {
            if (addPositionDialog.mode !== 'edit' || !addPositionDialog.editingItem) return [];
            const forbidden = collectAddedSubtreeIds(bomEdits, addPositionDialog.editingItem.id);
            const opts: TargetParentOption[] = [];
            for (const it of bom.items) {
              if (it.removalStatus === 'strikethrough') continue;
              if (!includeDoc && it.isDoc) continue;
              if (forbidden.has(it.id)) continue;
              opts.push({
                id: it.id,
                objekt: it.objekt,
                bauteilnummer: it.bauteilnummer,
                bezeichnung1: it.bezeichnung1,
                depth: it.depth,
              });
            }
            return opts;
          })()}
          previewObjektForParent={(targetParentId) =>
            getNextAppendObjekt(
              rawBom,
              bomEdits,
              targetParentId,
              includeDoc,
              addPositionDialog.editingItem
                ? collectAddedSubtreeIds(bomEdits, addPositionDialog.editingItem.id)
                : undefined
            )
          }
          onAdd={handleAddPosition}
          onSaveEdit={handleSaveEditedNewItem}
          onClose={() =>
            setAddPositionDialog({
              open: false,
              mode: 'add',
              parentItem: null,
              editingItem: null,
            })
          }
        />
      )}

      {bom && pdfModalPreset && (
        <PdfExportModal
          defaultProjectTitle={bom.fileName}
          aggregatedCount={allAggregatedBeistellteile.length}
          assemblyGroupsCount={byAssemblyBeistellteile.length}
          lieferabstimmungSuppliersCount={lieferabstimmungGroups.length}
          lieferabstimmungPartsCount={lieferabstimmungPartsCount}
          fastenersCount={aggregatedFasteners.length}
          fastenerScopeMode={fastenerConfig.scopeMode}
          buyers={beistellConfig.buyers}
          categories={beistellConfig.categories}
          defaultSummaryLevel={byAssemblySummaryLevel}
          maxSummaryLevel={maxSliderDepth}
          defaultSortMode={sortMode}
          preset={pdfModalPreset}
          currentDepthSlider={clampedDepthSlider}
          activeFiltersCount={activeFilters.length}
          includeDoc={includeDoc}
          revisionState={revisionState}
          savedExportMeta={exportMeta}
          onUpdateExportMeta={handleUpdateExportMeta}
          onExportPdf={handleExportPdf}
          onExportExcel={handleExportExcel}
          onClose={() => setPdfModalPreset(null)}
        />
      )}
    </div>
  );
}

export default App;
