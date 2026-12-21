import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  initialAnaliticas,
  initialAppccAgua,
  initialAppccIncidencias,
  initialAppccLimpieza,
  initialAppccPlagasMant,
  initialAppccProveedores,
  initialAppccResiduos,
  initialBodegaConfig,
  initialDepositos,
  initialElaboracion,
  initialEmbotellados,
  initialEntradasUva,
  initialInsumosMovimientos,
  initialParcelas,
  initialSalidas,
  initialAeatMateriasPrimas,
  initialAeatMateriasPrimasSumaAnterior,
  initialAeatProductoElaborado,
  initialMedioRuralL1Entradas,
  initialMedioRuralL1Salidas,
  initialMedioRuralL1SumaAnteriorEntradas,
  initialMedioRuralL1SumaAnteriorSalidas,
  initialMedioRuralL2Entradas,
  initialMedioRuralL2Salidas,
  initialMedioRuralL2SumaAnterior,
  initialMedioRuralL3Movimientos,
  initialMedioRuralL3SumaAnterior,
  initialMedioRuralL4Practicas,
  initialMedioRuralL5Procesos,
  initialFoggaDeclaraciones,
  initialInfoviDeclaraciones,
} from '../data/initialData';
import {
  AeatMateriaPrimaRegistro,
  AeatMateriaPrimaSumaAnterior,
  AeatProductoElaboradoRegistro,
  AnaliticaRegistro,
  AppccAguaRegistro,
  AppccIncidenciaRegistro,
  AppccLimpiezaRegistro,
  AppccPlagaMantenimientoRegistro,
  AppccProveedorRegistro,
  AppccResiduoRegistro,
  BodegaConfig,
  Deposito,
  ElaboracionDestinoItem,
  ElaboracionRegistro,
  EmbotelladoRegistro,
  EntradaDestinoAllocation,
  EntradaUva,
  InsumoStockSummary,
  MedioRuralEmbotelladoEntradaRegistro,
  MedioRuralEmbotelladoSalidaRegistro,
  MedioRuralEmbotelladoSumaAnterior,
  MedioRuralEntradaRegistro,
  MedioRuralEntradaSalidaSuma,
  MedioRuralMovProductoSumaAnterior,
  MedioRuralMovimientoProductoRegistro,
  MedioRuralPracticaEnologicaRegistro,
  MedioRuralProcesoElaboracionRegistro,
  MedioRuralSalidaRegistro,
  MovimientoInsumo,
  Parcela,
  SalidaRegistro,
  TipoEtiqueta,
  TipoRecipiente,
  FoggaMr441bDeclaracion,
  InfoviDeclaracion,
  InfoviMesPeriodo,
} from '../types/winery';
import {
  buildLimpiezaForElaboracion,
  buildLimpiezaForEmbotellado,
  buildLimpiezaForEntradaUva,
  buildResiduoForElaboracion,
  buildResiduosForEntradaUva,
  extractSuppliersFromInsumos,
  generateBackfillAguaUntilToday,
  generateScheduledAppccForMonth,
  getCategoriaZonaLd,
} from '../utils/appccAutomation';
import {
  buildAeatMateriaPrimaFromEntrada,
  buildAeatProductoFromElaboracion,
  buildAeatProductoFromEmbotellado,
  buildAeatProductoFromEntrada,
  buildAeatProductoFromSalida,
  recalculateProductoElaboradoBalances,
  shouldElaboracionBeInAeat,
  syncMateriasPrimasWithEntradas,
  syncProductoElaboradoWithBodega,
} from '../utils/aeatAutomation';
import {
  buildMedioRuralL1EntradaFromElab,
  buildMedioRuralL1EntradaFromVendimia,
  buildMedioRuralL1SalidaFromElab,
  buildMedioRuralL1SalidaFromEmbotellado,
  buildMedioRuralL2EntradaFromEmbotellado,
  buildMedioRuralL2SalidaFromSalida,
  buildMedioRuralL3FromElaboracion,
  buildMedioRuralL4FromElaboracion,
  buildMedioRuralL5FromElaboracion,
  buildMedioRuralL5FromEntrada,
  reindexLibro5Procesos,
  shouldElaboracionBeInLibro3,
  shouldElaboracionBeInLibro4,
  shouldElaboracionBeInLibro5,
  shouldElaboracionGenerateL1Entrada,
  shouldElaboracionGenerateL1Salida,
  syncMedioRuralLibro1,
  syncMedioRuralLibro2,
  syncMedioRuralLibro3,
  syncMedioRuralLibro4,
  syncMedioRuralLibro5,
} from '../utils/medioRuralAutomation';
import {
  generateFoggaDraftFromVendimia,
  generateInfoviDraftFromWinery,
  getInfoviPeriodBounds,
} from '../utils/foggaInfoviAutomation';
import { inferTipoVinoFromMarca, inferTipoVinoFromVarieties } from '../utils/wineType';
import { isSupabaseConfigured, supabase } from '../utils/supabaseClient';
import {
  DirtyIdsMap,
  RemoteSyncFlags,
  SYNC_TABLES,
  SyncTableName,
  WineryDatabaseState,
  pullAllFromSupabase,
  pushChangesToSupabase,
} from '../utils/supabaseSync';
import { loadIdbSafetySnapshot, saveIdbSafetySnapshot } from '../utils/idbBackup';
import { getLocalIsoDate } from '../utils/dateUtils';

const normalizeTipoRecipiente = (tipo: string): TipoRecipiente => {
  switch (tipo) {
    case 'Inox cerrado':
    case 'Barrica roble francés':
    case 'Barrica castaño':
    case 'Ánfora':
    case 'Inox':
    case 'Siempre lleno abierto':
      return tipo;
    case 'Acero Inox (Isotérmico)':
      return 'Inox cerrado';
    case 'Acero Inox (Siemprelleno)':
      return 'Siempre lleno abierto';
    case 'Barrica Roble Francés':
      return 'Barrica roble francés';
    case 'Barrica Roble Americano':
    case 'Tina de Roble':
      return 'Barrica castaño';
    case 'Tinaja de Barro / Cerámica':
      return 'Ánfora';
    default:
      return 'Inox';
  }
};

const LEGACY_DEP_ID_MAP: Record<string, string> = {
  'DEP-01': '1',
  'DEP-02': '2',
  'DEP-03': '14',
  'DEP-04': '10',
  'DEP-05': '3',
  'BAR-01': 'B1',
  'BAR-02': 'B2',
  'TIN-01': 'AN',
};

interface ReferentialCheckResult {
  canDelete: boolean;
  warning?: string;
  affectedCount: number;
  details: string[];
}

interface WineryContextType {
  bodegaConfig: BodegaConfig;
  updateBodegaConfig: (config: BodegaConfig) => void;

  parcelas: Parcela[];
  addParcela: (parcela: Omit<Parcela, 'id'>) => Parcela;
  updateParcela: (id: string, parcela: Partial<Parcela>) => void;
  deleteParcela: (id: string) => boolean;

  depositos: Deposito[];
  addDeposito: (deposito: Omit<Deposito, 'id'>) => Deposito;
  updateDeposito: (id: string, dep: Partial<Deposito>) => void;
  deleteDeposito: (id: string) => boolean;

  entradasUva: EntradaUva[];
  addEntradaUva: (entrada: Omit<EntradaUva, 'id' | 'fechaRegistro'>) => EntradaUva;
  addEntradasUvaBatch: (
    base: Omit<
      EntradaUva,
      | 'id'
      | 'fechaRegistro'
      | 'depositoDestinoId'
      | 'litrosMosto'
      | 'kgTotales'
      | 'desgloseVariedades'
      | 'tipoRecipiente'
      | 'identificacionVino'
      | 'rendimientoRealPorcentaje'
    >,
    baseKgTotales: number,
    baseDesgloseVariedades: EntradaUva['desgloseVariedades'],
    allocations: EntradaDestinoAllocation[]
  ) => EntradaUva[];
  updateEntradaUva: (id: string, entrada: Partial<EntradaUva>) => void;
  deleteEntradaUva: (id: string) => boolean;

  elaboraciones: ElaboracionRegistro[];
  addElaboracion: (elab: Omit<ElaboracionRegistro, 'id' | 'fechaRegistro'>) => ElaboracionRegistro;
  addElaboracionMulti: (
    base: Omit<ElaboracionRegistro, 'id' | 'fechaRegistro' | 'depositoDestinoId' | 'cantidadLitros' | 'identificacionVino'>,
    destinos: ElaboracionDestinoItem[]
  ) => ElaboracionRegistro[];
  updateElaboracion: (id: string, elab: Partial<ElaboracionRegistro>) => void;
  deleteElaboracion: (id: string) => boolean;

  embotellados: EmbotelladoRegistro[];
  addEmbotellado: (emb: Omit<EmbotelladoRegistro, 'id' | 'fechaRegistro' | 'cantidadBotellas075' | 'botellasDisponibles'>) => EmbotelladoRegistro;
  updateEmbotellado: (id: string, emb: Partial<EmbotelladoRegistro>) => void;
  deleteEmbotellado: (id: string) => boolean;

  salidas: SalidaRegistro[];
  addSalida: (salida: Omit<SalidaRegistro, 'id' | 'fechaRegistro'>) => SalidaRegistro;
  updateSalida: (id: string, salida: Partial<SalidaRegistro>) => void;
  deleteSalida: (id: string) => boolean;

  insumosMovimientos: MovimientoInsumo[];
  addMovimientoInsumo: (mov: Omit<MovimientoInsumo, 'id' | 'fechaRegistro'>) => MovimientoInsumo;
  updateMovimientoInsumo: (id: string, mov: Partial<MovimientoInsumo>) => void;
  deleteMovimientoInsumo: (id: string) => boolean;

  insumoStockSummary: InsumoStockSummary;

  analiticas: AnaliticaRegistro[];
  addAnalitica: (analitica: Omit<AnaliticaRegistro, 'id' | 'fechaRegistro'>) => AnaliticaRegistro;
  addAnaliticasBatch: (items: Array<Omit<AnaliticaRegistro, 'id' | 'fechaRegistro'>>) => AnaliticaRegistro[];
  updateAnalitica: (id: string, updated: Partial<AnaliticaRegistro>) => void;
  deleteAnalitica: (id: string) => boolean;

  // Registros APPCC / Sanidad
  appccAgua: AppccAguaRegistro[];
  addAppccAgua: (item: Omit<AppccAguaRegistro, 'id' | 'fechaRegistro'>) => AppccAguaRegistro;
  updateAppccAgua: (id: string, updated: Partial<AppccAguaRegistro>) => void;
  deleteAppccAgua: (id: string) => boolean;

  appccLimpieza: AppccLimpiezaRegistro[];
  addAppccLimpieza: (item: Omit<AppccLimpiezaRegistro, 'id' | 'fechaRegistro'>) => AppccLimpiezaRegistro;
  updateAppccLimpieza: (id: string, updated: Partial<AppccLimpiezaRegistro>) => void;
  toggleAppccLimpiezaCelda: (fecha: string, zonaEquipo: string) => void;
  deleteAppccLimpieza: (id: string) => boolean;

  appccResiduos: AppccResiduoRegistro[];
  addAppccResiduo: (item: Omit<AppccResiduoRegistro, 'id' | 'fechaRegistro'>) => AppccResiduoRegistro;
  updateAppccResiduo: (id: string, updated: Partial<AppccResiduoRegistro>) => void;
  deleteAppccResiduo: (id: string) => boolean;

  appccPlagasMant: AppccPlagaMantenimientoRegistro[];
  addAppccPlagaMant: (item: Omit<AppccPlagaMantenimientoRegistro, 'id' | 'fechaRegistro'>) => AppccPlagaMantenimientoRegistro;
  updateAppccPlagaMant: (id: string, updated: Partial<AppccPlagaMantenimientoRegistro>) => void;
  deleteAppccPlagaMant: (id: string) => boolean;

  appccProveedores: AppccProveedorRegistro[];
  addAppccProveedor: (item: Omit<AppccProveedorRegistro, 'id' | 'fechaRegistro'>) => AppccProveedorRegistro;
  updateAppccProveedor: (id: string, updated: Partial<AppccProveedorRegistro>) => void;
  deleteAppccProveedor: (id: string) => boolean;

  appccIncidencias: AppccIncidenciaRegistro[];
  addAppccIncidencia: (item: Omit<AppccIncidenciaRegistro, 'id' | 'fechaRegistro'>) => AppccIncidenciaRegistro;
  updateAppccIncidencia: (id: string, updated: Partial<AppccIncidenciaRegistro>) => void;
  deleteAppccIncidencia: (id: string) => boolean;

  generarRegistrosMesAppcc: (yearMonth: string, onlyUpToToday?: boolean) => number;

  // Libros Agencia Tributaria (II.EE.)
  aeatSumaAnterior: AeatMateriaPrimaSumaAnterior;
  updateAeatSumaAnterior: (suma: AeatMateriaPrimaSumaAnterior) => void;
  aeatMateriasPrimas: AeatMateriaPrimaRegistro[];
  addAeatMateriaPrima: (item: Omit<AeatMateriaPrimaRegistro, 'id' | 'fechaRegistro'>) => AeatMateriaPrimaRegistro;
  updateAeatMateriaPrima: (id: string, updated: Partial<AeatMateriaPrimaRegistro>) => void;
  deleteAeatMateriaPrima: (id: string) => boolean;
  syncAeatMateriasPrimasFromVendimia: () => number;

  aeatProductoElaborado: AeatProductoElaboradoRegistro[];
  addAeatProductoElaborado: (item: Omit<AeatProductoElaboradoRegistro, 'id' | 'fechaRegistro'>) => AeatProductoElaboradoRegistro;
  updateAeatProductoElaborado: (id: string, updated: Partial<AeatProductoElaboradoRegistro>) => void;
  deleteAeatProductoElaborado: (id: string) => boolean;
  syncAeatProductoElaboradoFromBodega: () => number;

  // Libros Medio Rural (5 libros Xunta de Galicia)
  mrL1SumaEntradas: MedioRuralEntradaSalidaSuma;
  updateMrL1SumaEntradas: (suma: MedioRuralEntradaSalidaSuma) => void;
  mrL1SumaSalidas: MedioRuralEntradaSalidaSuma;
  updateMrL1SumaSalidas: (suma: MedioRuralEntradaSalidaSuma) => void;
  mrL1Entradas: MedioRuralEntradaRegistro[];
  addMrL1Entrada: (item: Omit<MedioRuralEntradaRegistro, 'id' | 'fechaRegistro'>) => MedioRuralEntradaRegistro;
  updateMrL1Entrada: (id: string, updated: Partial<MedioRuralEntradaRegistro>) => void;
  deleteMrL1Entrada: (id: string) => boolean;
  mrL1Salidas: MedioRuralSalidaRegistro[];
  addMrL1Salida: (item: Omit<MedioRuralSalidaRegistro, 'id' | 'fechaRegistro'>) => MedioRuralSalidaRegistro;
  updateMrL1Salida: (id: string, updated: Partial<MedioRuralSalidaRegistro>) => void;
  deleteMrL1Salida: (id: string) => boolean;

  mrL2SumaAnterior: MedioRuralEmbotelladoSumaAnterior;
  updateMrL2SumaAnterior: (suma: MedioRuralEmbotelladoSumaAnterior) => void;
  mrL2Entradas: MedioRuralEmbotelladoEntradaRegistro[];
  addMrL2Entrada: (item: Omit<MedioRuralEmbotelladoEntradaRegistro, 'id' | 'fechaRegistro'>) => MedioRuralEmbotelladoEntradaRegistro;
  updateMrL2Entrada: (id: string, updated: Partial<MedioRuralEmbotelladoEntradaRegistro>) => void;
  deleteMrL2Entrada: (id: string) => boolean;
  mrL2Salidas: MedioRuralEmbotelladoSalidaRegistro[];
  addMrL2Salida: (item: Omit<MedioRuralEmbotelladoSalidaRegistro, 'id' | 'fechaRegistro'>) => MedioRuralEmbotelladoSalidaRegistro;
  updateMrL2Salida: (id: string, updated: Partial<MedioRuralEmbotelladoSalidaRegistro>) => void;
  deleteMrL2Salida: (id: string) => boolean;

  mrL3SumaAnterior: MedioRuralMovProductoSumaAnterior;
  updateMrL3SumaAnterior: (suma: MedioRuralMovProductoSumaAnterior) => void;
  mrL3Movimientos: MedioRuralMovimientoProductoRegistro[];
  addMrL3Movimiento: (item: Omit<MedioRuralMovimientoProductoRegistro, 'id' | 'fechaRegistro'>) => MedioRuralMovimientoProductoRegistro;
  updateMrL3Movimiento: (id: string, updated: Partial<MedioRuralMovimientoProductoRegistro>) => void;
  deleteMrL3Movimiento: (id: string) => boolean;

  mrL4Practicas: MedioRuralPracticaEnologicaRegistro[];
  addMrL4Practica: (item: Omit<MedioRuralPracticaEnologicaRegistro, 'id' | 'fechaRegistro'>) => MedioRuralPracticaEnologicaRegistro;
  updateMrL4Practica: (id: string, updated: Partial<MedioRuralPracticaEnologicaRegistro>) => void;
  deleteMrL4Practica: (id: string) => boolean;

  mrL5Procesos: MedioRuralProcesoElaboracionRegistro[];
  addMrL5Proceso: (item: Omit<MedioRuralProcesoElaboracionRegistro, 'id' | 'fechaRegistro'>) => MedioRuralProcesoElaboracionRegistro;
  updateMrL5Proceso: (id: string, updated: Partial<MedioRuralProcesoElaboracionRegistro>) => void;
  deleteMrL5Proceso: (id: string) => boolean;

  syncMedioRuralLibro: (libro: 1 | 2 | 3 | 4 | 5) => number;

  // Declaraciones oficiales FOGGA (MR441B) e INFOVI (AICA)
  foggaDeclaraciones: FoggaMr441bDeclaracion[];
  upsertFoggaDeclaracion: (dec: FoggaMr441bDeclaracion) => FoggaMr441bDeclaracion;
  deleteFoggaDeclaracion: (id: string) => void;
  confirmarFoggaPresentada: (
    campanaInicio: number,
    numeroEntrada?: string,
    fechaPresentacion?: string
  ) => void;

  infoviDeclaraciones: InfoviDeclaracion[];
  upsertInfoviDeclaracion: (dec: InfoviDeclaracion) => InfoviDeclaracion;
  deleteInfoviDeclaracion: (id: string) => void;
  confirmarInfoviPresentada: (campanaInicio: number, mes: InfoviMesPeriodo) => void;

  // Integrity checks
  checkReferentialIntegrity: (
    entityType: 'parcela' | 'deposito' | 'entrada' | 'elaboracion' | 'embotellado' | 'salida',
    id: string
  ) => ReferentialCheckResult;

  // Cloud Sync (Supabase Web <-> Mobile)
  syncStatus: 'synced' | 'pending' | 'syncing' | 'error';
  hasPendingSync: boolean;
  lastSyncAt: string | null;
  syncError: string | null;
  isSupabaseReady: boolean;
  syncWithCloud: (forceAll?: boolean) => Promise<boolean>;

  // System management
  resetFloorPlanPositions: () => void;
  exportDatabaseJSON: () => string;
  importDatabaseJSON: (jsonStr: string) => { ok: boolean; error?: string };
}

const STORAGE_KEY = 'adegatrace_db_v3_clean';

type SerializedSnapshot = {
  arrays: Partial<Record<SyncTableName, Map<string, string>>>;
  singletons: Record<string, string>;
};

const readStoredJson = <T,>(key: string, fallback: T): T => {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as T;
    if (Array.isArray(fallback) && !Array.isArray(parsed)) {
      return fallback;
    }
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
};

const getChangedRecordIds = <T extends { id: string }>(prevArr: T[], nextArr: T[]): string[] => {
  const prevMap = new Map(prevArr.map((item) => [item.id, JSON.stringify(item)]));
  const changed: string[] = [];
  nextArr.forEach((item) => {
    if (prevMap.get(item.id) !== JSON.stringify(item)) {
      changed.push(item.id);
    }
  });
  return changed;
};

const generateShortUidSuffix = (): string =>
  Math.random().toString(36).slice(2, 5).toUpperCase().padEnd(3, 'X');

const getNextSeqId = (items: Array<{ id: string }>, prefix: string, padLen = 3): string => {
  const maxSeq = items.reduce((max, item) => {
    if (item.id.startsWith(prefix)) {
      const num = parseInt(item.id.slice(prefix.length), 10);
      return Number.isFinite(num) && num > max ? num : max;
    }
    return max;
  }, 0);
  const seqStr = String(Math.max(items.length, maxSeq) + 1).padStart(padLen, '0');
  return `${prefix}${seqStr}-${generateShortUidSuffix()}`;
};

const hasAnyMapEntries = (map: DirtyIdsMap): boolean =>
  Object.values(map).some((ids) => Array.isArray(ids) && ids.length > 0);

const sanitizeDepositoNombre = (nombre?: string): string =>
  (nombre || '').replace(/\s*\(Fermentad[oa]r?\)/gi, '').trim();

const cleanTankLiters = (value: number): number => {
  const num = Number(value) || 0;
  return num < 0.01 ? 0 : Math.round(num * 100) / 100;
};

const sanitizeDepositoEmptyState = (dep: Deposito): Deposito => {
  const litros = cleanTankLiters(dep.litrosActuales);
  if (litros <= 0) {
    return {
      ...dep,
      litrosActuales: 0,
      estado: 'Vacío',
      vinoNombre: '',
      variedades: [],
    };
  }
  return {
    ...dep,
    litrosActuales: litros,
  };
};

const buildSerializedSnapshot = (s: WineryDatabaseState): SerializedSnapshot => {
  const toIdMap = <T extends { id: string }>(arr: T[]): Map<string, string> => {
    const map = new Map<string, string>();
    arr.forEach((item) => {
      map.set(item.id, JSON.stringify(item));
    });
    return map;
  };

  return {
    arrays: {
      parcelas: toIdMap(s.parcelas),
      depositos: toIdMap(s.depositos),
      entradas_uva: toIdMap(s.entradasUva),
      elaboraciones: toIdMap(s.elaboraciones),
      embotellados: toIdMap(s.embotellados),
      salidas: toIdMap(s.salidas),
      insumos_movimientos: toIdMap(s.insumosMovimientos),
      analiticas: toIdMap(s.analiticas),
      appcc_agua: toIdMap(s.appccAgua),
      appcc_limpieza: toIdMap(s.appccLimpieza),
      appcc_residuos: toIdMap(s.appccResiduos),
      appcc_plagas_mantenimiento: toIdMap(s.appccPlagasMant),
      appcc_proveedores: toIdMap(s.appccProveedores),
      appcc_incidencias: toIdMap(s.appccIncidencias),
      aeat_materias_primas: toIdMap(s.aeatMateriasPrimas),
      aeat_producto_elaborado: toIdMap(s.aeatProductoElaborado),
      mr_l1_entradas: toIdMap(s.mrL1Entradas),
      mr_l1_salidas: toIdMap(s.mrL1Salidas),
      mr_l2_entradas: toIdMap(s.mrL2Entradas),
      mr_l2_salidas: toIdMap(s.mrL2Salidas),
      mr_l3_movimientos: toIdMap(s.mrL3Movimientos),
      mr_l4_practicas: toIdMap(s.mrL4Practicas),
      mr_l5_procesos: toIdMap(s.mrL5Procesos),
      fogga_declaraciones: toIdMap(s.foggaDeclaraciones),
      infovi_declaraciones: toIdMap(s.infoviDeclaraciones),
    },
    singletons: {
      bodega_config: JSON.stringify(s.bodegaConfig),
      aeat_materias_primas_sumas: JSON.stringify(s.aeatSumaAnterior),
      mr_l1_sumas_entradas: JSON.stringify(s.mrL1SumaEntradas),
      mr_l1_sumas_salidas: JSON.stringify(s.mrL1SumaSalidas),
      mr_l2_sumas: JSON.stringify(s.mrL2SumaAnterior),
      mr_l3_sumas: JSON.stringify(s.mrL3SumaAnterior),
    },
  };
};

const WineryContext = createContext<WineryContextType | null>(null);

export const WineryProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [bodegaConfig, setBodegaConfig] = useState<BodegaConfig>(() => {
    const parsed = readStoredJson<BodegaConfig>(`${STORAGE_KEY}_config`, initialBodegaConfig);
    if (parsed.nombreBodega === 'Adega Vinhas & Microparaxes') {
      return { ...parsed, nombreBodega: 'Adega Microparaxes' };
    }
    return parsed;
  });

  const [parcelas, setParcelas] = useState<Parcela[]>(() =>
    readStoredJson<Parcela[]>(`${STORAGE_KEY}_parcelas`, initialParcelas)
  );

  const [depositos, setDepositos] = useState<Deposito[]>(() => {
    const parsed = readStoredJson<Deposito[] | null>(`${STORAGE_KEY}_depositos`, null);
    if (!parsed || !Array.isArray(parsed)) return initialDepositos;
    const hasFloorPlanCoords = parsed.some((d) => Boolean(d.plano));
    const looksLikeLegacyMock =
      !hasFloorPlanCoords &&
      parsed.every((d) => d.id in LEGACY_DEP_ID_MAP);

    if (looksLikeLegacyMock) {
      // Upgrade seamlessly to the 23 real floor-plan vessels while preserving user volumes
      const byNewId = new Map<string, Deposito>();
      parsed.forEach((oldDep) => {
        const mappedId = LEGACY_DEP_ID_MAP[oldDep.id];
        if (mappedId) byNewId.set(mappedId, oldDep);
      });
      return initialDepositos.map((baseDep) => {
        const prev = byNewId.get(baseDep.id);
        if (!prev) return baseDep;
        return sanitizeDepositoEmptyState({
          ...baseDep,
          litrosActuales: Math.min(baseDep.capacidadLitros, prev.litrosActuales),
          estado: prev.litrosActuales === 0 ? 'Vacío' : prev.estado,
          vinoNombre: prev.vinoNombre || baseDep.vinoNombre,
          variedades: prev.variedades?.length ? prev.variedades : baseDep.variedades,
          ultimaOperacion: prev.ultimaOperacion || baseDep.ultimaOperacion,
          fechaUltimaOperacion: prev.fechaUltimaOperacion || baseDep.fechaUltimaOperacion,
        });
      });
    }

    return parsed.map((d, idx) => {
      const baseMatch = initialDepositos.find((b) => b.id === d.id);
      return sanitizeDepositoEmptyState({
        ...d,
        nombre: sanitizeDepositoNombre(d.nombre),
        tipoRecipiente: normalizeTipoRecipiente(d.tipoRecipiente),
        plano: d.plano || baseMatch?.plano || {
          x: 680 + (idx % 3) * 65,
          y: 300 + Math.floor(idx / 3) * 80,
          zona: 'nave',
          forma:
            normalizeTipoRecipiente(d.tipoRecipiente).includes('Barrica')
              ? 'barrica'
              : normalizeTipoRecipiente(d.tipoRecipiente) === 'Ánfora'
              ? 'anfora'
              : 'cilindro',
        },
      });
    });
  });

  const [entradasUva, setEntradasUva] = useState<EntradaUva[]>(() => {
    const parsed = readStoredJson<EntradaUva[] | null>(`${STORAGE_KEY}_entradas`, null);
    if (!parsed || !Array.isArray(parsed)) return initialEntradasUva;
    return parsed.map((e) => ({
      ...e,
      depositoDestinoId: LEGACY_DEP_ID_MAP[e.depositoDestinoId] || e.depositoDestinoId,
      tipoRecipiente: normalizeTipoRecipiente(e.tipoRecipiente),
      tipoVino: e.tipoVino || inferTipoVinoFromVarieties(e.desgloseVariedades, e.parcelaNombre),
    }));
  });

  const [elaboraciones, setElaboraciones] = useState<ElaboracionRegistro[]>(() => {
    const parsed = readStoredJson<ElaboracionRegistro[] | null>(
      `${STORAGE_KEY}_elaboraciones`,
      null
    );
    if (!parsed || !Array.isArray(parsed)) return initialElaboracion;
    return parsed.map((el) => ({
      ...el,
      depositoOrigenId: LEGACY_DEP_ID_MAP[el.depositoOrigenId] || el.depositoOrigenId,
      depositoDestinoId: el.depositoDestinoId
        ? LEGACY_DEP_ID_MAP[el.depositoDestinoId] || el.depositoDestinoId
        : undefined,
      tipoVino: el.tipoVino || inferTipoVinoFromVarieties(el.porcentajesVariedades),
    }));
  });

  const [embotellados, setEmbotellados] = useState<EmbotelladoRegistro[]>(() => {
    const parsed = readStoredJson<EmbotelladoRegistro[] | null>(
      `${STORAGE_KEY}_embotellados`,
      null
    );
    if (!parsed || !Array.isArray(parsed)) return initialEmbotellados;
    return parsed.map((emb) => ({
      ...emb,
      depositoProcedenciaId:
        LEGACY_DEP_ID_MAP[emb.depositoProcedenciaId] || emb.depositoProcedenciaId,
      tipoVino: emb.tipoVino || inferTipoVinoFromMarca(emb.marca),
    }));
  });

  const [salidas, setSalidas] = useState<SalidaRegistro[]>(() =>
    readStoredJson<SalidaRegistro[]>(`${STORAGE_KEY}_salidas`, initialSalidas)
  );

  const [insumosMovimientos, setInsumosMovimientos] = useState<MovimientoInsumo[]>(() =>
    readStoredJson<MovimientoInsumo[]>(`${STORAGE_KEY}_insumos`, initialInsumosMovimientos)
  );

  const [analiticas, setAnaliticas] = useState<AnaliticaRegistro[]>(() =>
    readStoredJson<AnaliticaRegistro[]>(`${STORAGE_KEY}_analiticas`, initialAnaliticas)
  );

  const [appccAgua, setAppccAgua] = useState<AppccAguaRegistro[]>(() => {
    const parsed = readStoredJson<AppccAguaRegistro[] | null>(
      `${STORAGE_KEY}_appcc_agua`,
      null
    );
    if (!parsed || !Array.isArray(parsed)) return initialAppccAgua;
    return parsed.map((a) => ({
      ...a,
      lugarTomaMuestra: a.lugarTomaMuestra || 'Grifo zona elaboración',
      ph: typeof a.ph === 'number' ? a.ph : 7.2,
      aspecto: a.aspecto || (a.organolepticoConforme ? 'Limpio, incoloro, inodoro' : 'Revisar aspecto'),
    }));
  });

  const [appccLimpieza, setAppccLimpieza] = useState<AppccLimpiezaRegistro[]>(() => {
    const parsed = readStoredJson<AppccLimpiezaRegistro[] | null>(
      `${STORAGE_KEY}_appcc_limpieza`,
      null
    );
    if (!parsed || !Array.isArray(parsed)) return initialAppccLimpieza;
    const legacyZoneMap: Record<string, string> = {
      BARRICAS: 'B1',
      ÁNFORA: 'Ánfora1',
      ANFORA: 'Ánfora1',
      Nº4F: '4F',
      Nº5F: '5F',
      NºE1: 'E1',
      NºE2: 'E2',
      B3: 'B3 (160L)',
    };
    return parsed.map((item) => {
      const upper = item.zonaEquipo.toUpperCase();
      return legacyZoneMap[upper]
        ? { ...item, zonaEquipo: legacyZoneMap[upper] }
        : item;
    });
  });

  const [appccResiduos, setAppccResiduos] = useState<AppccResiduoRegistro[]>(() =>
    readStoredJson<AppccResiduoRegistro[]>(`${STORAGE_KEY}_appcc_residuos`, initialAppccResiduos)
  );

  const [appccPlagasMant, setAppccPlagasMant] = useState<AppccPlagaMantenimientoRegistro[]>(() =>
    readStoredJson<AppccPlagaMantenimientoRegistro[]>(
      `${STORAGE_KEY}_appcc_plagas_mant`,
      initialAppccPlagasMant
    )
  );

  const [appccProveedores, setAppccProveedores] = useState<AppccProveedorRegistro[]>(() =>
    readStoredJson<AppccProveedorRegistro[]>(
      `${STORAGE_KEY}_appcc_proveedores`,
      initialAppccProveedores
    )
  );

  const [appccIncidencias, setAppccIncidencias] = useState<AppccIncidenciaRegistro[]>(() =>
    readStoredJson<AppccIncidenciaRegistro[]>(
      `${STORAGE_KEY}_appcc_incidencias`,
      initialAppccIncidencias
    )
  );

  const [aeatSumaAnterior, setAeatSumaAnterior] = useState<AeatMateriaPrimaSumaAnterior>(() =>
    readStoredJson<AeatMateriaPrimaSumaAnterior>(
      `${STORAGE_KEY}_aeat_mp_suma`,
      initialAeatMateriasPrimasSumaAnterior
    )
  );

  const [aeatMateriasPrimas, setAeatMateriasPrimas] = useState<AeatMateriaPrimaRegistro[]>(() =>
    readStoredJson<AeatMateriaPrimaRegistro[]>(
      `${STORAGE_KEY}_aeat_mp`,
      initialAeatMateriasPrimas
    )
  );

  const [aeatProductoElaborado, setAeatProductoElaborado] = useState<AeatProductoElaboradoRegistro[]>(() =>
    readStoredJson<AeatProductoElaboradoRegistro[]>(
      `${STORAGE_KEY}_aeat_pe`,
      initialAeatProductoElaborado
    )
  );

  // Medio Rural states
  const [mrL1SumaEntradas, setMrL1SumaEntradas] = useState<MedioRuralEntradaSalidaSuma>(() =>
    readStoredJson<MedioRuralEntradaSalidaSuma>(
      `${STORAGE_KEY}_mr_l1_suma_ent`,
      initialMedioRuralL1SumaAnteriorEntradas
    )
  );
  const [mrL1SumaSalidas, setMrL1SumaSalidas] = useState<MedioRuralEntradaSalidaSuma>(() =>
    readStoredJson<MedioRuralEntradaSalidaSuma>(
      `${STORAGE_KEY}_mr_l1_suma_sal`,
      initialMedioRuralL1SumaAnteriorSalidas
    )
  );
  const [mrL1Entradas, setMrL1Entradas] = useState<MedioRuralEntradaRegistro[]>(() =>
    readStoredJson<MedioRuralEntradaRegistro[]>(
      `${STORAGE_KEY}_mr_l1_ent`,
      initialMedioRuralL1Entradas
    )
  );
  const [mrL1Salidas, setMrL1Salidas] = useState<MedioRuralSalidaRegistro[]>(() =>
    readStoredJson<MedioRuralSalidaRegistro[]>(
      `${STORAGE_KEY}_mr_l1_sal`,
      initialMedioRuralL1Salidas
    )
  );

  const [mrL2SumaAnterior, setMrL2SumaAnterior] = useState<MedioRuralEmbotelladoSumaAnterior>(() =>
    readStoredJson<MedioRuralEmbotelladoSumaAnterior>(
      `${STORAGE_KEY}_mr_l2_suma`,
      initialMedioRuralL2SumaAnterior
    )
  );
  const [mrL2Entradas, setMrL2Entradas] = useState<MedioRuralEmbotelladoEntradaRegistro[]>(() =>
    readStoredJson<MedioRuralEmbotelladoEntradaRegistro[]>(
      `${STORAGE_KEY}_mr_l2_ent`,
      initialMedioRuralL2Entradas
    )
  );
  const [mrL2Salidas, setMrL2Salidas] = useState<MedioRuralEmbotelladoSalidaRegistro[]>(() =>
    readStoredJson<MedioRuralEmbotelladoSalidaRegistro[]>(
      `${STORAGE_KEY}_mr_l2_sal`,
      initialMedioRuralL2Salidas
    )
  );

  const [mrL3SumaAnterior, setMrL3SumaAnterior] = useState<MedioRuralMovProductoSumaAnterior>(() =>
    readStoredJson<MedioRuralMovProductoSumaAnterior>(
      `${STORAGE_KEY}_mr_l3_suma`,
      initialMedioRuralL3SumaAnterior
    )
  );
  const [mrL3Movimientos, setMrL3Movimientos] = useState<MedioRuralMovimientoProductoRegistro[]>(() =>
    readStoredJson<MedioRuralMovimientoProductoRegistro[]>(
      `${STORAGE_KEY}_mr_l3_mov`,
      initialMedioRuralL3Movimientos
    )
  );

  const [mrL4Practicas, setMrL4Practicas] = useState<MedioRuralPracticaEnologicaRegistro[]>(() =>
    readStoredJson<MedioRuralPracticaEnologicaRegistro[]>(
      `${STORAGE_KEY}_mr_l4_pract`,
      initialMedioRuralL4Practicas
    )
  );

  const [mrL5Procesos, setMrL5Procesos] = useState<MedioRuralProcesoElaboracionRegistro[]>(() =>
    readStoredJson<MedioRuralProcesoElaboracionRegistro[]>(
      `${STORAGE_KEY}_mr_l5_proc`,
      initialMedioRuralL5Procesos
    )
  );

  // Declaraciones oficiales FOGGA MR441B e INFOVI AICA
  const [foggaDeclaraciones, setFoggaDeclaraciones] = useState<FoggaMr441bDeclaracion[]>(() => {
    const saved = localStorage.getItem(`${STORAGE_KEY}_fogga`);
    if (!saved) return initialFoggaDeclaraciones;
    try {
      const parsed = JSON.parse(saved) as FoggaMr441bDeclaracion[];
      if (!Array.isArray(parsed)) return initialFoggaDeclaraciones;
      const merged = [...parsed];
      initialFoggaDeclaraciones.forEach((seed) => {
        const idx = merged.findIndex(
          (item) => item.id === seed.id || item.campanaInicio === seed.campanaInicio
        );
        if (idx === -1) {
          merged.push(seed);
        }
      });
      return merged;
    } catch {
      return initialFoggaDeclaraciones;
    }
  });

  const [infoviDeclaraciones, setInfoviDeclaraciones] = useState<InfoviDeclaracion[]>(() => {
    const saved = localStorage.getItem(`${STORAGE_KEY}_infovi`);
    const todayIso = getLocalIsoDate();
    const sanitizeUnopened = (list: InfoviDeclaracion[]) =>
      list.map((d) => {
        if (d.origenDatos === 'importada_pdf') return d;
        const b = getInfoviPeriodBounds(d.campanaInicio, d.mes);
        if (todayIso < b.filingOpen && d.confirmadaPresentada) {
          return {
            ...d,
            estado: 'borrador' as const,
            estadoInfovi: 'BORRADOR' as const,
            cerradoPor: '',
            confirmadaPresentada: false,
            fechaUltGrabacion: undefined,
            fechaRecepcion: undefined,
          };
        }
        return d;
      });
    if (!saved) return initialInfoviDeclaraciones;
    try {
      const parsed = JSON.parse(saved) as InfoviDeclaracion[];
      if (!Array.isArray(parsed)) return initialInfoviDeclaraciones;
      const merged = [...parsed];
      initialInfoviDeclaraciones.forEach((seed) => {
        const idx = merged.findIndex(
          (item) =>
            item.id === seed.id ||
            (item.campanaInicio === seed.campanaInicio && item.mes === seed.mes)
        );
        if (idx === -1) {
          merged.push(seed);
        }
      });
      return sanitizeUnopened(merged);
    } catch {
      return initialInfoviDeclaraciones;
    }
  });

  // Cloud Sync refs & state
  const initialDirtyIds = readStoredJson<DirtyIdsMap>(`${STORAGE_KEY}_dirty_ids`, {});
  const initialPendingDeletes = readStoredJson<DirtyIdsMap>(`${STORAGE_KEY}_pending_deletes`, {});
  const initialKnownSyncedIds = readStoredJson<DirtyIdsMap>(`${STORAGE_KEY}_known_synced_ids`, {});

  const dirtyIdsRef = useRef<DirtyIdsMap>(initialDirtyIds);
  const pendingDeletesRef = useRef<DirtyIdsMap>(initialPendingDeletes);
  const knownSyncedIdsRef = useRef<DirtyIdsMap>(initialKnownSyncedIds);
  const isSyncingRef = useRef(false);
  const pendingResyncRef = useRef(false);
  const hasStartedInitialSyncRef = useRef(false);
  const hasCheckedIdbRecoveryRef = useRef(false);
  const prevSnapshotRef = useRef<SerializedSnapshot | null>(null);
  const currentStateRef = useRef<WineryDatabaseState | null>(null);

  const [hasPendingSync, setHasPendingSync] = useState<boolean>(
    () => hasAnyMapEntries(initialDirtyIds) || hasAnyMapEntries(initialPendingDeletes)
  );
  const [syncStatus, setSyncStatus] = useState<'synced' | 'pending' | 'syncing' | 'error'>(() =>
    hasAnyMapEntries(initialDirtyIds) || hasAnyMapEntries(initialPendingDeletes)
      ? 'pending'
      : 'synced'
  );
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(() =>
    localStorage.getItem(`${STORAGE_KEY}_last_sync`)
  );
  const lastSyncAtRef = useRef<string | null>(localStorage.getItem(`${STORAGE_KEY}_last_sync`));
  const [syncError, setSyncError] = useState<string | null>(null);

  const persistKnownSyncedIds = useCallback(() => {
    try {
      localStorage.setItem(
        `${STORAGE_KEY}_known_synced_ids`,
        JSON.stringify(knownSyncedIdsRef.current)
      );
    } catch {
      // Ignore storage quota errors
    }
  }, []);

  const persistDirtyQueues = useCallback(() => {
    try {
      localStorage.setItem(`${STORAGE_KEY}_dirty_ids`, JSON.stringify(dirtyIdsRef.current));
      localStorage.setItem(
        `${STORAGE_KEY}_pending_deletes`,
        JSON.stringify(pendingDeletesRef.current)
      );
    } catch {
      // Ignore storage quota errors
    }
    const pending =
      hasAnyMapEntries(dirtyIdsRef.current) || hasAnyMapEntries(pendingDeletesRef.current);
    setHasPendingSync(pending);
    if (pending && !isSyncingRef.current) {
      setSyncStatus('pending');
    }
  }, []);

  const markRecordsDirty = useCallback(
    (table: SyncTableName, ids: string[]) => {
      const validIds = ids.filter(Boolean);
      if (validIds.length === 0) return;
      const curr = new Set(dirtyIdsRef.current[table] || []);
      validIds.forEach((id) => curr.add(id));
      dirtyIdsRef.current[table] = Array.from(curr);
      if (pendingDeletesRef.current[table]?.length) {
        const idSet = new Set(validIds);
        pendingDeletesRef.current[table] = pendingDeletesRef.current[table]!.filter(
          (x) => !idSet.has(x)
        );
      }
      persistDirtyQueues();
    },
    [persistDirtyQueues]
  );

  const hasOperationalRecords = useCallback(
    (s: WineryDatabaseState): boolean =>
      s.parcelas.length > 0 ||
      s.entradasUva.length > 0 ||
      s.elaboraciones.length > 0 ||
      s.embotellados.length > 0 ||
      s.salidas.length > 0 ||
      s.insumosMovimientos.length > 0 ||
      s.analiticas.length > 0 ||
      s.appccAgua.length > 0 ||
      s.appccLimpieza.length > 0 ||
      s.appccResiduos.length > 0 ||
      s.appccPlagasMant.length > 0 ||
      s.appccProveedores.length > 0 ||
      s.appccIncidencias.length > 0 ||
      s.aeatMateriasPrimas.length > 0 ||
      s.aeatProductoElaborado.length > 0 ||
      s.mrL1Entradas.length > 0 ||
      s.mrL1Salidas.length > 0 ||
      s.mrL2Entradas.length > 0 ||
      s.mrL2Salidas.length > 0 ||
      s.mrL3Movimientos.length > 0 ||
      s.mrL4Practicas.length > 0 ||
      s.mrL5Procesos.length > 0,
    []
  );

  const hasCustomDataOrConfig = useCallback(
    (s: WineryDatabaseState): boolean =>
      hasOperationalRecords(s) ||
      s.depositos.some((d) => d.litrosActuales > 0 || (d.vinoNombre || '').trim().length > 0) ||
      Boolean(
        s.bodegaConfig.cifNif?.trim() ||
          s.bodegaConfig.numeroRegistroVitivinicola?.trim() ||
          s.bodegaConfig.direccion?.trim() ||
          s.bodegaConfig.responsableTecnico?.trim()
      ),
    [hasOperationalRecords]
  );

  const applyRemoteState = useCallback(
    (
      remote: WineryDatabaseState,
      missingOptionalTables?: SyncTableName[],
      remoteFlags?: RemoteSyncFlags
    ) => {
      const prevLocal = currentStateRef.current;

      const normalizedRemoteDepositos = remote.depositos.map((d, idx) => {
        const baseMatch = initialDepositos.find((b) => b.id === d.id);
        return sanitizeDepositoEmptyState({
          ...d,
          nombre: sanitizeDepositoNombre(d.nombre),
          tipoRecipiente: normalizeTipoRecipiente(d.tipoRecipiente),
          plano: d.plano || baseMatch?.plano || {
            x: 680 + (idx % 3) * 65,
            y: 300 + Math.floor(idx / 3) * 80,
            zona: 'nave',
            forma: normalizeTipoRecipiente(d.tipoRecipiente).includes('Barrica')
              ? 'barrica'
              : normalizeTipoRecipiente(d.tipoRecipiente) === 'Ánfora'
              ? 'anfora'
              : 'cilindro',
          },
        });
      });

      const preservedUnsynced: DirtyIdsMap = {};
      const markPreserved = (table: SyncTableName, id: string) => {
        const list = preservedUnsynced[table] || [];
        if (!list.includes(id)) preservedUnsynced[table] = [...list, id];
      };

      // Merge remote array with any local records never confirmed in Supabase (not in knownSyncedIds)
      const mergeWithUnsyncedLocal = <T extends { id: string }>(
        table: SyncTableName,
        localArr: T[] | undefined,
        remoteArr: T[]
      ): T[] => {
        const remoteIds = new Set(remoteArr.map((r) => r.id));
        const knownSet = new Set(knownSyncedIdsRef.current[table] || []);
        const pendingDelSet = new Set(pendingDeletesRef.current[table] || []);
        const extras: T[] = [];
        (localArr || []).forEach((item) => {
          if (!remoteIds.has(item.id) && !pendingDelSet.has(item.id) && !knownSet.has(item.id)) {
            extras.push(item);
            markPreserved(table, item.id);
          }
        });
        knownSyncedIdsRef.current[table] = remoteArr.map((r) => r.id);
        return extras.length > 0 ? [...extras, ...remoteArr] : remoteArr;
      };

      const mergedParcelas = mergeWithUnsyncedLocal('parcelas', prevLocal?.parcelas, remote.parcelas);
      const mergedEntradas = mergeWithUnsyncedLocal(
        'entradas_uva',
        prevLocal?.entradasUva,
        remote.entradasUva
      );
      const mergedElaboraciones = mergeWithUnsyncedLocal(
        'elaboraciones',
        prevLocal?.elaboraciones,
        remote.elaboraciones
      );
      const mergedEmbotelladosRaw = mergeWithUnsyncedLocal(
        'embotellados',
        prevLocal?.embotellados,
        remote.embotellados
      );
      const mergedSalidas = mergeWithUnsyncedLocal('salidas', prevLocal?.salidas, remote.salidas);
      const mergedInsumos = mergeWithUnsyncedLocal(
        'insumos_movimientos',
        prevLocal?.insumosMovimientos,
        remote.insumosMovimientos
      );
      const mergedAnaliticas = mergeWithUnsyncedLocal(
        'analiticas',
        prevLocal?.analiticas,
        remote.analiticas
      );
      const mergedAppccAgua = mergeWithUnsyncedLocal(
        'appcc_agua',
        prevLocal?.appccAgua,
        remote.appccAgua
      );
      const mergedAppccLimpieza = mergeWithUnsyncedLocal(
        'appcc_limpieza',
        prevLocal?.appccLimpieza,
        remote.appccLimpieza
      );
      const mergedAppccResiduos = mergeWithUnsyncedLocal(
        'appcc_residuos',
        prevLocal?.appccResiduos,
        remote.appccResiduos
      );
      const mergedAppccPlagas = mergeWithUnsyncedLocal(
        'appcc_plagas_mantenimiento',
        prevLocal?.appccPlagasMant,
        remote.appccPlagasMant
      );
      const mergedAppccProveedores = mergeWithUnsyncedLocal(
        'appcc_proveedores',
        prevLocal?.appccProveedores,
        remote.appccProveedores
      );
      const mergedAppccIncidencias = mergeWithUnsyncedLocal(
        'appcc_incidencias',
        prevLocal?.appccIncidencias,
        remote.appccIncidencias
      );
      const mergedAeatMp = mergeWithUnsyncedLocal(
        'aeat_materias_primas',
        prevLocal?.aeatMateriasPrimas,
        remote.aeatMateriasPrimas
      );
      const mergedAeatPe = mergeWithUnsyncedLocal(
        'aeat_producto_elaborado',
        prevLocal?.aeatProductoElaborado,
        remote.aeatProductoElaborado
      );
      const mergedMrL1Ent = mergeWithUnsyncedLocal(
        'mr_l1_entradas',
        prevLocal?.mrL1Entradas,
        remote.mrL1Entradas
      );
      const mergedMrL1Sal = mergeWithUnsyncedLocal(
        'mr_l1_salidas',
        prevLocal?.mrL1Salidas,
        remote.mrL1Salidas
      );
      const mergedMrL2Ent = mergeWithUnsyncedLocal(
        'mr_l2_entradas',
        prevLocal?.mrL2Entradas,
        remote.mrL2Entradas
      );
      const mergedMrL2Sal = mergeWithUnsyncedLocal(
        'mr_l2_salidas',
        prevLocal?.mrL2Salidas,
        remote.mrL2Salidas
      );
      const mergedMrL3Mov = mergeWithUnsyncedLocal(
        'mr_l3_movimientos',
        prevLocal?.mrL3Movimientos,
        remote.mrL3Movimientos
      );
      const mergedMrL4 = mergeWithUnsyncedLocal(
        'mr_l4_practicas',
        prevLocal?.mrL4Practicas,
        remote.mrL4Practicas
      );
      const mergedMrL5 = mergeWithUnsyncedLocal(
        'mr_l5_procesos',
        prevLocal?.mrL5Procesos,
        remote.mrL5Procesos
      );

      const applyFogga = !missingOptionalTables?.includes('fogga_declaraciones');
      const applyInfovi = !missingOptionalTables?.includes('infovi_declaraciones');

      const mergedFogga = applyFogga
        ? mergeWithUnsyncedLocal(
            'fogga_declaraciones',
            prevLocal?.foggaDeclaraciones,
            remote.foggaDeclaraciones
          )
        : prevLocal?.foggaDeclaraciones ?? [];

      const mergedInfovi = applyInfovi
        ? mergeWithUnsyncedLocal(
            'infovi_declaraciones',
            prevLocal?.infoviDeclaraciones,
            remote.infoviDeclaraciones
          )
        : prevLocal?.infoviDeclaraciones ?? [];

      const useRemoteDepositos = !remoteFlags || remoteFlags.hasDepositos;
      const finalDepositos = useRemoteDepositos
        ? mergeWithUnsyncedLocal('depositos', prevLocal?.depositos, normalizedRemoteDepositos)
        : prevLocal?.depositos ?? normalizedRemoteDepositos;

      const useRemoteConfig =
        !remoteFlags ||
        remoteFlags.hasConfig ||
        !prevLocal ||
        JSON.stringify(prevLocal.bodegaConfig) === JSON.stringify(initialBodegaConfig);
      const finalConfig = useRemoteConfig ? remote.bodegaConfig : prevLocal.bodegaConfig;
      if (!useRemoteConfig) markPreserved('bodega_config', 'default');

      const finalAeatSuma =
        !remoteFlags || remoteFlags.hasAeatSuma || !prevLocal
          ? remote.aeatSumaAnterior
          : prevLocal.aeatSumaAnterior;
      const finalMrL1SumaEnt =
        !remoteFlags || remoteFlags.hasMrL1SumaEntradas || !prevLocal
          ? remote.mrL1SumaEntradas
          : prevLocal.mrL1SumaEntradas;
      const finalMrL1SumaSal =
        !remoteFlags || remoteFlags.hasMrL1SumaSalidas || !prevLocal
          ? remote.mrL1SumaSalidas
          : prevLocal.mrL1SumaSalidas;
      const finalMrL2Suma =
        !remoteFlags || remoteFlags.hasMrL2Suma || !prevLocal
          ? remote.mrL2SumaAnterior
          : prevLocal.mrL2SumaAnterior;
      const finalMrL3Suma =
        !remoteFlags || remoteFlags.hasMrL3Suma || !prevLocal
          ? remote.mrL3SumaAnterior
          : prevLocal.mrL3SumaAnterior;

      const normalizedEmbotellados = mergedEmbotelladosRaw.map((emb) => {
        const totalSalidasParaEsteLote = mergedSalidas
          .filter((s) => s.lote === emb.lote || s.embotelladoId === emb.id)
          .reduce((sum, s) => sum + s.cantidadBotellas, 0);
        const disponible = Math.max(0, emb.cantidadBotellas075 - totalSalidasParaEsteLote);
        return emb.botellasDisponibles === disponible
          ? emb
          : { ...emb, botellasDisponibles: disponible };
      });

      persistKnownSyncedIds();

      const appliedState: WineryDatabaseState = {
        bodegaConfig: finalConfig,
        parcelas: mergedParcelas,
        depositos: finalDepositos,
        entradasUva: mergedEntradas,
        elaboraciones: mergedElaboraciones,
        embotellados: normalizedEmbotellados,
        salidas: mergedSalidas,
        insumosMovimientos: mergedInsumos,
        analiticas: mergedAnaliticas,
        appccAgua: mergedAppccAgua,
        appccLimpieza: mergedAppccLimpieza,
        appccResiduos: mergedAppccResiduos,
        appccPlagasMant: mergedAppccPlagas,
        appccProveedores: mergedAppccProveedores,
        appccIncidencias: mergedAppccIncidencias,
        aeatSumaAnterior: finalAeatSuma,
        aeatMateriasPrimas: mergedAeatMp,
        aeatProductoElaborado: mergedAeatPe,
        mrL1SumaEntradas: finalMrL1SumaEnt,
        mrL1SumaSalidas: finalMrL1SumaSal,
        mrL1Entradas: mergedMrL1Ent,
        mrL1Salidas: mergedMrL1Sal,
        mrL2SumaAnterior: finalMrL2Suma,
        mrL2Entradas: mergedMrL2Ent,
        mrL2Salidas: mergedMrL2Sal,
        mrL3SumaAnterior: finalMrL3Suma,
        mrL3Movimientos: mergedMrL3Mov,
        mrL4Practicas: mergedMrL4,
        mrL5Procesos: mergedMrL5,
        foggaDeclaraciones: mergedFogga,
        infoviDeclaraciones: mergedInfovi,
      };

      // Queue any preserved local-only records so they upload cleanly to Supabase
      (Object.keys(preservedUnsynced) as SyncTableName[]).forEach((tbl) => {
        const ids = preservedUnsynced[tbl];
        if (ids?.length) {
          markRecordsDirty(tbl, ids);
        }
      });

      const nextRemoteSnap = buildSerializedSnapshot(appliedState);
      const prevSnap = prevSnapshotRef.current;

      const snapshotsEqual = (a: SerializedSnapshot | null, b: SerializedSnapshot): boolean => {
        if (!a) return false;
        const aKeys = Object.keys(a.singletons);
        const bKeys = Object.keys(b.singletons);
        if (aKeys.length !== bKeys.length) return false;
        for (const k of bKeys) {
          if (a.singletons[k] !== b.singletons[k]) return false;
        }
        for (const table of Object.keys(b.arrays) as SyncTableName[]) {
          const mapA = a.arrays[table];
          const mapB = b.arrays[table];
          if (!mapA || !mapB || mapA.size !== mapB.size) return false;
          for (const [id, val] of mapB.entries()) {
            if (mapA.get(id) !== val) return false;
          }
        }
        return true;
      };

      if (snapshotsEqual(prevSnap, nextRemoteSnap)) {
        return;
      }

      // Rolling local safety snapshot before applying remote state updates
      if (prevLocal && hasOperationalRecords(prevLocal)) {
        try {
          localStorage.setItem(
            `${STORAGE_KEY}_pre_sync_backup`,
            JSON.stringify({ savedAt: new Date().toISOString(), state: prevLocal })
          );
        } catch {
          // Ignore quota limits
        }
      }

      prevSnapshotRef.current = nextRemoteSnap;
      currentStateRef.current = appliedState;

      setBodegaConfig(appliedState.bodegaConfig);
      setParcelas(appliedState.parcelas);
      setDepositos(appliedState.depositos);
      setEntradasUva(appliedState.entradasUva);
      setElaboraciones(appliedState.elaboraciones);
      setEmbotellados(appliedState.embotellados);
      setSalidas(appliedState.salidas);
      setInsumosMovimientos(appliedState.insumosMovimientos);
      setAnaliticas(appliedState.analiticas);
      setAppccAgua(appliedState.appccAgua);
      setAppccLimpieza(appliedState.appccLimpieza);
      setAppccResiduos(appliedState.appccResiduos);
      setAppccPlagasMant(appliedState.appccPlagasMant);
      setAppccProveedores(appliedState.appccProveedores);
      setAppccIncidencias(appliedState.appccIncidencias);
      setAeatSumaAnterior(appliedState.aeatSumaAnterior);
      setAeatMateriasPrimas(appliedState.aeatMateriasPrimas);
      setAeatProductoElaborado(appliedState.aeatProductoElaborado);
      setMrL1SumaEntradas(appliedState.mrL1SumaEntradas);
      setMrL1SumaSalidas(appliedState.mrL1SumaSalidas);
      setMrL1Entradas(appliedState.mrL1Entradas);
      setMrL1Salidas(appliedState.mrL1Salidas);
      setMrL2SumaAnterior(appliedState.mrL2SumaAnterior);
      setMrL2Entradas(appliedState.mrL2Entradas);
      setMrL2Salidas(appliedState.mrL2Salidas);
      setMrL3SumaAnterior(appliedState.mrL3SumaAnterior);
      setMrL3Movimientos(appliedState.mrL3Movimientos);
      setMrL4Practicas(appliedState.mrL4Practicas);
      setMrL5Procesos(appliedState.mrL5Procesos);
      if (applyFogga) {
        setFoggaDeclaraciones(appliedState.foggaDeclaraciones);
      }
      if (applyInfovi) {
        setInfoviDeclaraciones(appliedState.infoviDeclaraciones);
      }
    },
    [hasOperationalRecords, markRecordsDirty, persistKnownSyncedIds]
  );

  const queueExistingOperationalRecordsForSync = useCallback(
    (s: WineryDatabaseState) => {
      const addAll = (table: SyncTableName, ids: string[]) => {
        if (ids.length === 0) return;
        const curr = new Set(dirtyIdsRef.current[table] || []);
        ids.forEach((id) => curr.add(id));
        dirtyIdsRef.current[table] = Array.from(curr);
      };

      addAll('parcelas', s.parcelas.map((x) => x.id));
      addAll('depositos', s.depositos.map((x) => x.id));
      addAll('entradas_uva', s.entradasUva.map((x) => x.id));
      addAll('elaboraciones', s.elaboraciones.map((x) => x.id));
      addAll('embotellados', s.embotellados.map((x) => x.id));
      addAll('salidas', s.salidas.map((x) => x.id));
      addAll('insumos_movimientos', s.insumosMovimientos.map((x) => x.id));
      addAll('analiticas', s.analiticas.map((x) => x.id));
      addAll('appcc_agua', s.appccAgua.map((x) => x.id));
      addAll('appcc_limpieza', s.appccLimpieza.map((x) => x.id));
      addAll('appcc_residuos', s.appccResiduos.map((x) => x.id));
      addAll('appcc_plagas_mantenimiento', s.appccPlagasMant.map((x) => x.id));
      addAll('appcc_proveedores', s.appccProveedores.map((x) => x.id));
      addAll('appcc_incidencias', s.appccIncidencias.map((x) => x.id));
      addAll('aeat_materias_primas', s.aeatMateriasPrimas.map((x) => x.id));
      addAll('aeat_producto_elaborado', s.aeatProductoElaborado.map((x) => x.id));
      addAll('aeat_materias_primas_sumas', ['default']);
      addAll('mr_l1_sumas', ['entradas', 'salidas']);
      addAll('mr_l1_entradas', s.mrL1Entradas.map((x) => x.id));
      addAll('mr_l1_salidas', s.mrL1Salidas.map((x) => x.id));
      addAll('mr_l2_sumas', ['default']);
      addAll('mr_l2_entradas', s.mrL2Entradas.map((x) => x.id));
      addAll('mr_l2_salidas', s.mrL2Salidas.map((x) => x.id));
      addAll('mr_l3_sumas', ['default']);
      addAll('mr_l3_movimientos', s.mrL3Movimientos.map((x) => x.id));
      addAll('mr_l4_practicas', s.mrL4Practicas.map((x) => x.id));
      addAll('mr_l5_procesos', s.mrL5Procesos.map((x) => x.id));
      addAll('fogga_declaraciones', s.foggaDeclaraciones.map((x) => x.id));
      addAll('infovi_declaraciones', s.infoviDeclaraciones.map((x) => x.id));
      addAll('bodega_config', ['default']);
      persistDirtyQueues();
    },
    [persistDirtyQueues]
  );

  const syncWithCloud = useCallback(
    async (forceAll = false): Promise<boolean> => {
      if (!isSupabaseConfigured || !supabase) {
        setSyncStatus('error');
        setSyncError('Faltan las variables VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY.');
        return false;
      }

      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setSyncStatus(
          hasAnyMapEntries(dirtyIdsRef.current) || hasAnyMapEntries(pendingDeletesRef.current)
            ? 'pending'
            : 'error'
        );
        setSyncError('Sin conexión a internet. Los cambios quedan guardados localmente.');
        return false;
      }

      if (isSyncingRef.current) {
        pendingResyncRef.current = true;
        return false;
      }

      isSyncingRef.current = true;
      setSyncStatus('syncing');
      setSyncError(null);

      try {
        const snapshotDirty: DirtyIdsMap = {};
        const snapshotDeletes: DirtyIdsMap = {};
        SYNC_TABLES.forEach((t) => {
          if (dirtyIdsRef.current[t]?.length) snapshotDirty[t] = [...dirtyIdsRef.current[t]!];
          if (pendingDeletesRef.current[t]?.length) snapshotDeletes[t] = [...pendingDeletesRef.current[t]!];
        });

        const hasChanges = forceAll || hasAnyMapEntries(snapshotDirty) || hasAnyMapEntries(snapshotDeletes);

        if (hasChanges && currentStateRef.current) {
          const pushRes = await pushChangesToSupabase(
            currentStateRef.current,
            snapshotDirty,
            snapshotDeletes,
            forceAll
          );

          if (!pushRes.ok) {
            setSyncStatus('error');
            setSyncError(pushRes.errorMessage);
            return false;
          }

          // Clear pushed IDs & record them in knownSyncedIdsRef
          SYNC_TABLES.forEach((t) => {
            if (forceAll && currentStateRef.current) {
              dirtyIdsRef.current[t] = [];
              pendingDeletesRef.current[t] = [];
              const snapNow = buildSerializedSnapshot(currentStateRef.current);
              const allIds = snapNow.arrays[t] ? Array.from(snapNow.arrays[t]!.keys()) : [];
              if (allIds.length > 0) {
                knownSyncedIdsRef.current[t] = allIds;
              }
            } else {
              const pushedUpserts = snapshotDirty[t] || [];
              const pushedDeletes = snapshotDeletes[t] || [];
              const pushedUpsertSet = new Set(pushedUpserts);
              const pushedDeleteSet = new Set(pushedDeletes);
              if (pushedUpserts.length > 0) {
                const known = new Set(knownSyncedIdsRef.current[t] || []);
                pushedUpserts.forEach((id) => known.add(id));
                knownSyncedIdsRef.current[t] = Array.from(known);
              }
              if (pushedDeletes.length > 0 && knownSyncedIdsRef.current[t]?.length) {
                knownSyncedIdsRef.current[t] = knownSyncedIdsRef.current[t]!.filter(
                  (id) => !pushedDeleteSet.has(id)
                );
              }
              if (dirtyIdsRef.current[t]?.length) {
                dirtyIdsRef.current[t] = dirtyIdsRef.current[t]!.filter((id) => !pushedUpsertSet.has(id));
              }
              if (pendingDeletesRef.current[t]?.length) {
                pendingDeletesRef.current[t] = pendingDeletesRef.current[t]!.filter(
                  (id) => !pushedDeleteSet.has(id)
                );
              }
            }
          });
          persistKnownSyncedIds();
          persistDirtyQueues();
        }

        const pullRes = await pullAllFromSupabase();
        if (!pullRes.ok) {
          setSyncStatus('error');
          setSyncError(pullRes.errorMessage);
          return false;
        }

        // Protection against overwriting local saved data when remote DB is empty
        // (even if lastSyncAt was set in an earlier session or after recreating Supabase SQL)
        const localLive = currentStateRef.current;
        if (
          localLive &&
          pullRes.state &&
          hasCustomDataOrConfig(localLive) &&
          !hasCustomDataOrConfig(pullRes.state)
        ) {
          queueExistingOperationalRecordsForSync(localLive);
          if (!hasChanges) {
            pendingResyncRef.current = true;
          }
          setSyncStatus('pending');
          return true;
        }

        const stillDirty =
          hasAnyMapEntries(dirtyIdsRef.current) || hasAnyMapEntries(pendingDeletesRef.current);

        if (pullRes.state && !stillDirty) {
          applyRemoteState(pullRes.state, pullRes.missingOptionalTables, pullRes.remoteFlags);
        }

        const stillDirtyAfterMerge =
          hasAnyMapEntries(dirtyIdsRef.current) || hasAnyMapEntries(pendingDeletesRef.current);
        if (stillDirtyAfterMerge && !hasChanges) {
          pendingResyncRef.current = true;
        }

        const nowIso = new Date().toISOString();
        lastSyncAtRef.current = nowIso;
        setLastSyncAt(nowIso);
        try {
          localStorage.setItem(`${STORAGE_KEY}_last_sync`, nowIso);
        } catch {
          // Ignore quota limits
        }
        setSyncError(null);
        setSyncStatus(stillDirtyAfterMerge ? 'pending' : 'synced');
        return true;
      } finally {
        isSyncingRef.current = false;
        if (pendingResyncRef.current) {
          pendingResyncRef.current = false;
          setTimeout(() => {
            void syncWithCloud(false);
          }, 300);
        }
      }
    },
    [
      applyRemoteState,
      hasCustomDataOrConfig,
      persistDirtyQueues,
      persistKnownSyncedIds,
      queueExistingOperationalRecordsForSync,
    ]
  );

  // Persist to localStorage & track per-record dirty diffs for Supabase sync
  useEffect(() => {
    const stateObj: WineryDatabaseState = {
      bodegaConfig,
      parcelas,
      depositos,
      entradasUva,
      elaboraciones,
      embotellados,
      salidas,
      insumosMovimientos,
      analiticas,
      appccAgua,
      appccLimpieza,
      appccResiduos,
      appccPlagasMant,
      appccProveedores,
      appccIncidencias,
      aeatSumaAnterior,
      aeatMateriasPrimas,
      aeatProductoElaborado,
      mrL1SumaEntradas,
      mrL1SumaSalidas,
      mrL1Entradas,
      mrL1Salidas,
      mrL2SumaAnterior,
      mrL2Entradas,
      mrL2Salidas,
      mrL3SumaAnterior,
      mrL3Movimientos,
      mrL4Practicas,
      mrL5Procesos,
      foggaDeclaraciones,
      infoviDeclaraciones,
    };

    currentStateRef.current = stateObj;

    try {
      localStorage.setItem(`${STORAGE_KEY}_config`, JSON.stringify(bodegaConfig));
      localStorage.setItem(`${STORAGE_KEY}_parcelas`, JSON.stringify(parcelas));
      localStorage.setItem(`${STORAGE_KEY}_depositos`, JSON.stringify(depositos));
      localStorage.setItem(`${STORAGE_KEY}_entradas`, JSON.stringify(entradasUva));
      localStorage.setItem(`${STORAGE_KEY}_elaboraciones`, JSON.stringify(elaboraciones));
      localStorage.setItem(`${STORAGE_KEY}_embotellados`, JSON.stringify(embotellados));
      localStorage.setItem(`${STORAGE_KEY}_salidas`, JSON.stringify(salidas));
      localStorage.setItem(`${STORAGE_KEY}_insumos`, JSON.stringify(insumosMovimientos));
      localStorage.setItem(`${STORAGE_KEY}_analiticas`, JSON.stringify(analiticas));
      localStorage.setItem(`${STORAGE_KEY}_appcc_agua`, JSON.stringify(appccAgua));
      localStorage.setItem(`${STORAGE_KEY}_appcc_limpieza`, JSON.stringify(appccLimpieza));
      localStorage.setItem(`${STORAGE_KEY}_appcc_residuos`, JSON.stringify(appccResiduos));
      localStorage.setItem(`${STORAGE_KEY}_appcc_plagas_mant`, JSON.stringify(appccPlagasMant));
      localStorage.setItem(`${STORAGE_KEY}_appcc_proveedores`, JSON.stringify(appccProveedores));
      localStorage.setItem(`${STORAGE_KEY}_appcc_incidencias`, JSON.stringify(appccIncidencias));
      localStorage.setItem(`${STORAGE_KEY}_aeat_mp_suma`, JSON.stringify(aeatSumaAnterior));
      localStorage.setItem(`${STORAGE_KEY}_aeat_mp`, JSON.stringify(aeatMateriasPrimas));
      localStorage.setItem(`${STORAGE_KEY}_aeat_pe`, JSON.stringify(aeatProductoElaborado));
      localStorage.setItem(`${STORAGE_KEY}_mr_l1_suma_ent`, JSON.stringify(mrL1SumaEntradas));
      localStorage.setItem(`${STORAGE_KEY}_mr_l1_suma_sal`, JSON.stringify(mrL1SumaSalidas));
      localStorage.setItem(`${STORAGE_KEY}_mr_l1_ent`, JSON.stringify(mrL1Entradas));
      localStorage.setItem(`${STORAGE_KEY}_mr_l1_sal`, JSON.stringify(mrL1Salidas));
      localStorage.setItem(`${STORAGE_KEY}_mr_l2_suma`, JSON.stringify(mrL2SumaAnterior));
      localStorage.setItem(`${STORAGE_KEY}_mr_l2_ent`, JSON.stringify(mrL2Entradas));
      localStorage.setItem(`${STORAGE_KEY}_mr_l2_sal`, JSON.stringify(mrL2Salidas));
      localStorage.setItem(`${STORAGE_KEY}_mr_l3_suma`, JSON.stringify(mrL3SumaAnterior));
      localStorage.setItem(`${STORAGE_KEY}_mr_l3_mov`, JSON.stringify(mrL3Movimientos));
      localStorage.setItem(`${STORAGE_KEY}_mr_l4_pract`, JSON.stringify(mrL4Practicas));
      localStorage.setItem(`${STORAGE_KEY}_mr_l5_proc`, JSON.stringify(mrL5Procesos));
      localStorage.setItem(`${STORAGE_KEY}_fogga`, JSON.stringify(foggaDeclaraciones));
      localStorage.setItem(`${STORAGE_KEY}_infovi`, JSON.stringify(infoviDeclaraciones));
    } catch {
      // Ignore storage quota limits
    }

    if (hasCustomDataOrConfig(stateObj)) {
      void saveIdbSafetySnapshot(stateObj);
    }

    const nextSnap = buildSerializedSnapshot(stateObj);

    if (!prevSnapshotRef.current) {
      prevSnapshotRef.current = nextSnap;
      if (!lastSyncAtRef.current && hasCustomDataOrConfig(stateObj)) {
        queueExistingOperationalRecordsForSync(stateObj);
      }
      return;
    }

    const prevSnap = prevSnapshotRef.current;
    let detectedChange = false;

    const addDirty = (table: SyncTableName, id: string) => {
      const curr = new Set(dirtyIdsRef.current[table] || []);
      curr.add(id);
      dirtyIdsRef.current[table] = Array.from(curr);
      if (pendingDeletesRef.current[table]?.length) {
        pendingDeletesRef.current[table] = pendingDeletesRef.current[table]!.filter((x) => x !== id);
      }
      detectedChange = true;
    };

    const addDelete = (table: SyncTableName, id: string) => {
      const curr = new Set(pendingDeletesRef.current[table] || []);
      curr.add(id);
      pendingDeletesRef.current[table] = Array.from(curr);
      if (dirtyIdsRef.current[table]?.length) {
        dirtyIdsRef.current[table] = dirtyIdsRef.current[table]!.filter((x) => x !== id);
      }
      detectedChange = true;
    };

    (Object.keys(nextSnap.arrays) as SyncTableName[]).forEach((table) => {
      const prevMap = prevSnap.arrays[table] || new Map<string, string>();
      const nextMap = nextSnap.arrays[table] || new Map<string, string>();

      nextMap.forEach((jsonVal, id) => {
        if (prevMap.get(id) !== jsonVal) {
          addDirty(table, id);
        }
      });

      prevMap.forEach((_jsonVal, id) => {
        if (!nextMap.has(id)) {
          addDelete(table, id);
        }
      });
    });

    if (prevSnap.singletons.bodega_config !== nextSnap.singletons.bodega_config) {
      addDirty('bodega_config', 'default');
    }
    if (
      prevSnap.singletons.aeat_materias_primas_sumas !==
      nextSnap.singletons.aeat_materias_primas_sumas
    ) {
      addDirty('aeat_materias_primas_sumas', 'default');
    }
    if (prevSnap.singletons.mr_l1_sumas_entradas !== nextSnap.singletons.mr_l1_sumas_entradas) {
      addDirty('mr_l1_sumas', 'entradas');
    }
    if (prevSnap.singletons.mr_l1_sumas_salidas !== nextSnap.singletons.mr_l1_sumas_salidas) {
      addDirty('mr_l1_sumas', 'salidas');
    }
    if (prevSnap.singletons.mr_l2_sumas !== nextSnap.singletons.mr_l2_sumas) {
      addDirty('mr_l2_sumas', 'default');
    }
    if (prevSnap.singletons.mr_l3_sumas !== nextSnap.singletons.mr_l3_sumas) {
      addDirty('mr_l3_sumas', 'default');
    }

    prevSnapshotRef.current = nextSnap;

    if (detectedChange) {
      persistDirtyQueues();
    }
  }, [
    bodegaConfig,
    parcelas,
    depositos,
    entradasUva,
    elaboraciones,
    embotellados,
    salidas,
    insumosMovimientos,
    analiticas,
    appccAgua,
    appccLimpieza,
    appccResiduos,
    appccPlagasMant,
    appccProveedores,
    appccIncidencias,
    aeatSumaAnterior,
    aeatMateriasPrimas,
    aeatProductoElaborado,
    mrL1SumaEntradas,
    mrL1SumaSalidas,
    mrL1Entradas,
    mrL1Salidas,
    mrL2SumaAnterior,
    mrL2Entradas,
    mrL2Salidas,
    mrL3SumaAnterior,
    mrL3Movimientos,
    mrL4Practicas,
    mrL5Procesos,
    foggaDeclaraciones,
    infoviDeclaraciones,
    persistDirtyQueues,
  ]);

  // Debounced automatic push to Supabase after 3 minutes without new local changes
  useEffect(() => {
    if (!hasPendingSync || !isSupabaseConfigured) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;

    const timer = setTimeout(() => {
      void syncWithCloud(false);
    }, 3 * 60 * 1000);

    return () => clearTimeout(timer);
  }, [hasPendingSync, syncWithCloud, bodegaConfig, parcelas, depositos, entradasUva, elaboraciones, embotellados, salidas, insumosMovimientos, analiticas, appccAgua, appccLimpieza, appccResiduos, appccPlagasMant, appccProveedores, appccIncidencias, aeatSumaAnterior, aeatMateriasPrimas, aeatProductoElaborado, mrL1SumaEntradas, mrL1SumaSalidas, mrL1Entradas, mrL1Salidas, mrL2SumaAnterior, mrL2Entradas, mrL2Salidas, mrL3SumaAnterior, mrL3Movimientos, mrL4Practicas, mrL5Procesos, foggaDeclaraciones, infoviDeclaraciones]);

  // Flush pending local changes immediately if user closes/reloads/hides app before 3-min timer
  useEffect(() => {
    if (!hasPendingSync || !isSupabaseConfigured) return;
    const handleVisibilityOrHide = () => {
      if (document.visibilityState === 'hidden' && navigator.onLine) {
        void syncWithCloud(false);
      }
    };
    const handlePageHide = () => {
      if (navigator.onLine) {
        void syncWithCloud(false);
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityOrHide);
    window.addEventListener('pagehide', handlePageHide);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityOrHide);
      window.removeEventListener('pagehide', handlePageHide);
    };
  }, [hasPendingSync, syncWithCloud]);

  // Recover from IndexedDB backup if localStorage started empty on this origin, then run initial cloud sync
  useEffect(() => {
    if (hasCheckedIdbRecoveryRef.current) return;
    hasCheckedIdbRecoveryRef.current = true;

    const bootstrap = async () => {
      const liveNow = currentStateRef.current;
      if (liveNow && !hasCustomDataOrConfig(liveNow)) {
        const idbState = await loadIdbSafetySnapshot();
        if (idbState && hasCustomDataOrConfig(idbState)) {
          applyRemoteState(idbState);
          queueExistingOperationalRecordsForSync(idbState);
        }
      }

      if (isSupabaseConfigured && supabase && !hasStartedInitialSyncRef.current) {
        hasStartedInitialSyncRef.current = true;
        if (typeof navigator === 'undefined' || navigator.onLine) {
          void syncWithCloud(false);
        }
      }
    };

    void bootstrap();
  }, [applyRemoteState, hasCustomDataOrConfig, queueExistingOperationalRecordsForSync, syncWithCloud]);

  // Dynamic stock calculation for packaging supplies (Insumos)
  const insumoStockSummary = useMemo<InsumoStockSummary>(() => {
    const summary: InsumoStockSummary = {
      corchos: {
        natural: 0,
        '1+1': 0,
      },
      botellas: {
        verde: 0,
        transparente: 0,
      },
      lacreKg: 0,
      etiquetas: {
        xouba: 0,
        congostras: 0,
        roucon: 0,
        fontan: 0,
        seixo: 0,
        palleiros: 0,
        rosado: 0,
      },
      cajas: {
        '2 botellas': 0,
        '3 botellas': 0,
        '6 botellas': 0,
      },
    };

    insumosMovimientos.forEach((mov) => {
      const multiplier = mov.movimiento === 'salida' ? -1 : 1;
      const cant = mov.cantidad * multiplier;

      if (mov.tipoInsumo === 'corchos') {
        if (mov.subtipo === 'natural') summary.corchos.natural += cant;
        else if (mov.subtipo === '1+1') summary.corchos['1+1'] += cant;
      } else if (mov.tipoInsumo === 'botellas') {
        if (mov.subtipo === 'verde') summary.botellas.verde += cant;
        else if (mov.subtipo === 'transparente') summary.botellas.transparente += cant;
      } else if (mov.tipoInsumo === 'lacre') {
        summary.lacreKg += cant;
      } else if (mov.tipoInsumo === 'etiquetas') {
        const key = mov.subtipo.toLowerCase() as TipoEtiqueta;
        if (key in summary.etiquetas) {
          summary.etiquetas[key] += cant;
        }
      } else if (mov.tipoInsumo === 'cajas') {
        if (mov.subtipo === '2 botellas') summary.cajas['2 botellas'] += cant;
        else if (mov.subtipo === '3 botellas') summary.cajas['3 botellas'] += cant;
        else if (mov.subtipo === '6 botellas') summary.cajas['6 botellas'] += cant;
      }
    });

    return summary;
  }, [insumosMovimientos]);

  // Recalculate available bottles whenever salidas change
  useEffect(() => {
    setEmbotellados((prev) => {
      let changed = false;
      const next = prev.map((emb) => {
        const totalSalidasParaEsteLote = salidas
          .filter((s) => s.lote === emb.lote || s.embotelladoId === emb.id)
          .reduce((sum, s) => sum + s.cantidadBotellas, 0);

        const disponible = Math.max(0, emb.cantidadBotellas075 - totalSalidasParaEsteLote);
        if (emb.botellasDisponibles !== disponible) {
          changed = true;
          return { ...emb, botellasDisponibles: disponible };
        }
        return emb;
      });
      return changed ? next : prev;
    });
  }, [salidas]);

  // Referential integrity check helper
  const checkReferentialIntegrity = (
    entityType: 'parcela' | 'deposito' | 'entrada' | 'elaboracion' | 'embotellado' | 'salida',
    id: string
  ): ReferentialCheckResult => {
    const details: string[] = [];

    if (entityType === 'parcela') {
      const entradasVinculadas = entradasUva.filter((e) => e.parcelaId === id);
      if (entradasVinculadas.length > 0) {
        details.push(
          `Tiene ${entradasVinculadas.length} entradas de uva asociadas (${entradasVinculadas.map((e) => e.id).join(', ')}).`
        );
        return {
          canDelete: false,
          warning: 'No se puede eliminar la parcela mientras tenga entradas de vendimia registradas. Elimine o reasigne primero esas entradas.',
          affectedCount: entradasVinculadas.length,
          details,
        };
      }
    }

    if (entityType === 'deposito') {
      const entradasEnDep = entradasUva.filter((e) => e.depositoDestinoId === id);
      const elabOrigen = elaboraciones.filter((e) => e.depositoOrigenId === id);
      const elabDest = elaboraciones.filter((e) => e.depositoDestinoId === id);
      const embProcedencia = embotellados.filter((e) => e.depositoProcedenciaId === id);

      const total = entradasEnDep.length + elabOrigen.length + elabDest.length + embProcedencia.length;
      if (total > 0) {
        if (entradasEnDep.length > 0) details.push(`${entradasEnDep.length} entradas de uva recibidas`);
        if (elabOrigen.length > 0) details.push(`${elabOrigen.length} operaciones como origen`);
        if (elabDest.length > 0) details.push(`${elabDest.length} operaciones como destino`);
        if (embProcedencia.length > 0) details.push(`${embProcedencia.length} embotellados realizados`);

        return {
          canDelete: false,
          warning: `El depósito contiene historial de trazabilidad activo (${details.join(', ')}). Vacíelo o elimine primero los registros vinculados.`,
          affectedCount: total,
          details,
        };
      }
    }

    if (entityType === 'embotellado') {
      const emb = embotellados.find((e) => e.id === id);
      if (emb) {
        const salidasLote = salidas.filter((s) => s.lote === emb.lote || s.embotelladoId === emb.id);
        if (salidasLote.length > 0) {
          details.push(`${salidasLote.length} salidas/ventas registradas para el lote ${emb.lote}`);
          return {
            canDelete: false,
            warning: `No se puede eliminar el embotellado de lote "${emb.lote}" porque ya existen salidas/albaranes emitidos para este lote.`,
            affectedCount: salidasLote.length,
            details,
          };
        }
      }
    }

    return {
      canDelete: true,
      affectedCount: 0,
      details: [],
    };
  };

  const getLiveState = (): WineryDatabaseState =>
    currentStateRef.current || {
      bodegaConfig,
      parcelas,
      depositos,
      entradasUva,
      elaboraciones,
      embotellados,
      salidas,
      insumosMovimientos,
      analiticas,
      appccAgua,
      appccLimpieza,
      appccResiduos,
      appccPlagasMant,
      appccProveedores,
      appccIncidencias,
      aeatSumaAnterior,
      aeatMateriasPrimas,
      aeatProductoElaborado,
      mrL1SumaEntradas,
      mrL1SumaSalidas,
      mrL1Entradas,
      mrL1Salidas,
      mrL2SumaAnterior,
      mrL2Entradas,
      mrL2Salidas,
      mrL3SumaAnterior,
      mrL3Movimientos,
      mrL4Practicas,
      mrL5Procesos,
      foggaDeclaraciones,
      infoviDeclaraciones,
    };

  // CRUD: BodegaConfig
  const updateBodegaConfig = (config: BodegaConfig) => {
    const live = getLiveState();
    currentStateRef.current = { ...live, bodegaConfig: config };
    setBodegaConfig(config);
  };

  // CRUD: Parcelas
  const addParcela = (parcelaData: Omit<Parcela, 'id'>): Parcela => {
    const live = getLiveState();
    const newId = getNextSeqId(live.parcelas, 'PARC-', 2);
    const newParcela: Parcela = {
      ...parcelaData,
      id: newId,
    };
    const nextParcelas = [...live.parcelas, newParcela];
    currentStateRef.current = { ...live, parcelas: nextParcelas };
    setParcelas(nextParcelas);
    return newParcela;
  };

  const updateParcela = (id: string, updated: Partial<Parcela>) => {
    const live = getLiveState();
    const prevParcela = live.parcelas.find((p) => p.id === id);
    const nextParcelas = live.parcelas.map((p) => (p.id === id ? { ...p, ...updated } : p));
    let nextEntradas = live.entradasUva;
    if (prevParcela && updated.nombre && updated.nombre !== prevParcela.nombre) {
      nextEntradas = live.entradasUva.map((e) =>
        e.parcelaId === id ? { ...e, parcelaNombre: updated.nombre! } : e
      );
      setEntradasUva(nextEntradas);
    }
    currentStateRef.current = { ...live, parcelas: nextParcelas, entradasUva: nextEntradas };
    setParcelas(nextParcelas);
  };

  const deleteParcela = (id: string): boolean => {
    const check = checkReferentialIntegrity('parcela', id);
    if (!check.canDelete) return false;
    const live = getLiveState();
    const nextParcelas = live.parcelas.filter((p) => p.id !== id);
    currentStateRef.current = { ...live, parcelas: nextParcelas };
    setParcelas(nextParcelas);
    return true;
  };

  // CRUD: Depositos
  const addDeposito = (depData: Omit<Deposito, 'id'>): Deposito => {
    const live = getLiveState();
    const newId = depData.codigo.trim() || `DEP-${String(live.depositos.length + 1).padStart(2, '0')}`;
    const defaultForma =
      depData.tipoRecipiente.includes('Barrica')
        ? 'barrica'
        : depData.tipoRecipiente === 'Ánfora'
        ? 'anfora'
        : 'cilindro';
    const newDep: Deposito = {
      ...depData,
      capacidadLitros: Number(depData.capacidadLitros) || 0,
      litrosActuales: Number(depData.litrosActuales) || 0,
      id: newId,
      codigo: newId,
      plano: depData.plano || {
        x: 685,
        y: 360 + ((live.depositos.length % 4) * 70),
        zona: 'nave',
        forma: defaultForma,
      },
    };
    const nextDepositos = [...live.depositos, newDep];
    currentStateRef.current = { ...live, depositos: nextDepositos };
    setDepositos(nextDepositos);
    return newDep;
  };

  const updateDeposito = (id: string, updated: Partial<Deposito>) => {
    const live = getLiveState();
    const nextDepositos = live.depositos.map((d) => {
      if (d.id !== id) return d;
      const nextCap =
        updated.capacidadLitros !== undefined
          ? Number(updated.capacidadLitros) || 0
          : d.capacidadLitros;
      const nextLitros =
        updated.litrosActuales !== undefined
          ? cleanTankLiters(Number(updated.litrosActuales) || 0)
          : cleanTankLiters(d.litrosActuales);
      return sanitizeDepositoEmptyState({
        ...d,
        ...updated,
        capacidadLitros: nextCap,
        litrosActuales: nextLitros,
      });
    });
    currentStateRef.current = { ...live, depositos: nextDepositos };
    setDepositos(nextDepositos);
  };

  const deleteDeposito = (id: string): boolean => {
    const check = checkReferentialIntegrity('deposito', id);
    if (!check.canDelete) return false;
    const live = getLiveState();
    const nextDepositos = live.depositos.filter((d) => d.id !== id);
    currentStateRef.current = { ...live, depositos: nextDepositos };
    setDepositos(nextDepositos);
    return true;
  };

  // CRUD: Entradas de Uva
  const getEntradaLiters = (ent: Pick<EntradaUva, 'litrosMosto' | 'litrosEstimadosMosto' | 'kgTotales'>): number =>
    ent.litrosMosto || ent.litrosEstimadosMosto || Math.round(ent.kgTotales * 0.68);

  const adjustTankVarieties = (
    varieties: Deposito['variedades'] | undefined,
    desglose: EntradaUva['desgloseVariedades'],
    kgTotales: number,
    totalLiters: number,
    sign: 1 | -1
  ) => {
    const currentVarieties = (varieties || []).map((cv) => ({ ...cv }));
    desglose.forEach((v) => {
      const vLiters = Math.round((v.kg / (kgTotales || 1)) * totalLiters);
      const idx = currentVarieties.findIndex(
        (cv) => cv.variedad.toLowerCase() === v.variedad.toLowerCase()
      );
      if (idx >= 0) {
        currentVarieties[idx] = {
          ...currentVarieties[idx],
          litros: Math.max(0, currentVarieties[idx].litros + sign * vLiters),
        };
      } else if (sign > 0 && vLiters > 0) {
        currentVarieties.push({
          variedad: v.variedad,
          litros: vLiters,
          porcentaje: 0,
        });
      }
    });

    const filtered = currentVarieties.filter((item) => item.litros > 0);
    const totalV = filtered.reduce((sum, item) => sum + item.litros, 0) || 1;
    return filtered.map((item) => ({
      ...item,
      porcentaje: Math.round((item.litros / totalV) * 100),
    }));
  };

  const scaleTankVarietiesForNewLiters = (
    varieties: Deposito['variedades'] | undefined,
    targetLiters: number
  ): Deposito['variedades'] => {
    if (targetLiters <= 0 || !varieties || varieties.length === 0) return [];
    const currentTotal = varieties.reduce((sum, v) => sum + (Number(v.litros) || 0), 0);
    if (currentTotal <= 0) {
      const pctTotal = varieties.reduce((sum, v) => sum + (Number(v.porcentaje) || 0), 0) || 100;
      return varieties
        .map((v) => {
          const litros = Math.round((targetLiters * (Number(v.porcentaje) || 0)) / pctTotal);
          return {
            variedad: v.variedad,
            litros,
            porcentaje: Math.round(((Number(v.porcentaje) || 0) / pctTotal) * 100),
          };
        })
        .filter((v) => v.litros > 0);
    }
    const factor = targetLiters / currentTotal;
    const scaled = varieties
      .map((v) => ({
        variedad: v.variedad,
        litros: Math.max(0, Math.round((Number(v.litros) || 0) * factor)),
        porcentaje: 0,
      }))
      .filter((v) => v.litros > 0);
    const newTotal = scaled.reduce((sum, v) => sum + v.litros, 0) || 1;
    return scaled.map((v) => ({
      ...v,
      porcentaje: Math.round((v.litros / newTotal) * 100),
    }));
  };

  const mergeTransferredVarieties = (
    destVarieties: Deposito['variedades'] | undefined,
    sourceVarieties: Deposito['variedades'] | undefined,
    fallbackPcts: Array<{ variedad: string; porcentaje: number }>,
    movedLiters: number
  ): Deposito['variedades'] => {
    const merged = (destVarieties || []).map((v) => ({ ...v }));
    if (movedLiters <= 0) return merged;

    const srcPool =
      sourceVarieties && sourceVarieties.length > 0
        ? sourceVarieties.map((v) => ({
            variedad: v.variedad,
            weight: Number(v.litros) || Number(v.porcentaje) || 0,
          }))
        : (fallbackPcts || []).map((v) => ({
            variedad: v.variedad,
            weight: Number(v.porcentaje) || 0,
          }));

    const totalWeight = srcPool.reduce((sum, item) => sum + item.weight, 0);
    if (totalWeight <= 0) return merged;

    srcPool.forEach((item) => {
      const addLiters = Math.round((item.weight / totalWeight) * movedLiters);
      if (addLiters <= 0) return;
      const idx = merged.findIndex(
        (m) => m.variedad.toLowerCase() === item.variedad.toLowerCase()
      );
      if (idx >= 0) {
        merged[idx] = {
          ...merged[idx],
          litros: (Number(merged[idx].litros) || 0) + addLiters,
        };
      } else {
        merged.push({
          variedad: item.variedad,
          litros: addLiters,
          porcentaje: 0,
        });
      }
    });

    const filtered = merged.filter((m) => m.litros > 0);
    const total = filtered.reduce((sum, m) => sum + m.litros, 0) || 1;
    return filtered.map((m) => ({
      ...m,
      porcentaje: Math.round((m.litros / total) * 100),
    }));
  };

  const recomputeTankLatestOp = (
    depositoId: string,
    entradas: EntradaUva[],
    elabs: ElaboracionRegistro[],
    embs: EmbotelladoRegistro[],
    currentLitros: number
  ): { ultimaOperacion?: string; fechaUltimaOperacion?: string } => {
    if (currentLitros <= 0) {
      return { ultimaOperacion: undefined, fechaUltimaOperacion: undefined };
    }
    const candidates: Array<{ fecha: string; fechaRegistro: string; label: string }> = [];
    entradas.forEach((e) => {
      if (e.depositoDestinoId === depositoId) {
        candidates.push({
          fecha: e.fecha || '',
          fechaRegistro: e.fechaRegistro || '',
          label: `Entrada uva vendimia (${e.kgTotales} kg)`,
        });
      }
    });
    elabs.forEach((el) => {
      if (el.depositoOrigenId === depositoId) {
        candidates.push({
          fecha: el.fecha || '',
          fechaRegistro: el.fechaRegistro || '',
          label: el.operacionRealizada,
        });
      } else if (el.destinoTipo === 'deposito' && el.depositoDestinoId === depositoId) {
        candidates.push({
          fecha: el.fecha || '',
          fechaRegistro: el.fechaRegistro || '',
          label: `Recepción ${el.operacionRealizada} desde ${el.depositoOrigenId}`,
        });
      } else if (el.mezclaComponentes?.some((c) => c.depositoId === depositoId)) {
        candidates.push({
          fecha: el.fecha || '',
          fechaRegistro: el.fechaRegistro || '',
          label: `${el.operacionRealizada} (${depositoId})`,
        });
      }
    });
    embs.forEach((emb) => {
      if (emb.depositoProcedenciaId === depositoId) {
        candidates.push({
          fecha: emb.fecha || '',
          fechaRegistro: emb.fechaRegistro || '',
          label: `Embotellado Lote ${emb.lote} (${emb.cantidadBotellas075} bot)`,
        });
      }
    });
    if (candidates.length === 0) {
      return { ultimaOperacion: undefined, fechaUltimaOperacion: undefined };
    }
    candidates.sort(
      (a, b) =>
        b.fecha.localeCompare(a.fecha) || b.fechaRegistro.localeCompare(a.fechaRegistro)
    );
    return {
      ultimaOperacion: candidates[0].label,
      fechaUltimaOperacion: candidates[0].fecha || undefined,
    };
  };

  const applyElaboracionToTanks = (
    currentDepositos: Deposito[],
    elab: ElaboracionRegistro,
    sign: 1 | -1,
    remainingCtx?: {
      entradas: EntradaUva[];
      elaboraciones: ElaboracionRegistro[];
      embotellados: EmbotelladoRegistro[];
    }
  ): Deposito[] => {
    const origTankBefore = currentDepositos.find((d) => d.id === elab.depositoOrigenId);
    const destTankBefore = elab.depositoDestinoId
      ? currentDepositos.find((d) => d.id === elab.depositoDestinoId)
      : undefined;
    const isTransferOut =
      elab.destinoTipo === 'deposito' &&
      Boolean(elab.depositoDestinoId) &&
      elab.depositoDestinoId !== elab.depositoOrigenId;
    const isLegacyLossOut = elab.destinoTipo === 'merma_limpieza';
    const mermaOut = isLegacyLossOut ? 0 : Math.max(0, Number(elab.mermaLitros) || 0);
    const validMix = (elab.mezclaComponentes || []).filter(
      (c) => Boolean(c.depositoId) && Number(c.litros) > 0
    );

    if (validMix.length > 0) {
      const targetTankId =
        elab.destinoTipo === 'deposito' && elab.depositoDestinoId
          ? elab.depositoDestinoId
          : elab.depositoOrigenId;
      const targetTankBefore = currentDepositos.find((d) => d.id === targetTankId);
      const totalMixedLiters = validMix.reduce((sum, c) => sum + Number(c.litros), 0);
      const outByTank = new Map<string, number>();
      validMix.forEach((c) => {
        outByTank.set(c.depositoId, (outByTank.get(c.depositoId) || 0) + Number(c.litros));
      });

      let incomingBlendVarieties: Deposito['variedades'] = [];
      if (sign === 1) {
        validMix.forEach((c) => {
          const compDep = currentDepositos.find((cd) => cd.id === c.depositoId);
          const compLitros = cleanTankLiters(Number(compDep?.litrosActuales) || 0);
          const compVars =
            compDep && compLitros > 0
              ? scaleTankVarietiesForNewLiters(compDep.variedades, compLitros)
              : undefined;
          incomingBlendVarieties = mergeTransferredVarieties(
            incomingBlendVarieties,
            compVars,
            elab.porcentajesVariedades,
            Number(c.litros)
          );
        });
      }

      return currentDepositos.map((d) => {
        const currLitros = cleanTankLiters(Number(d.litrosActuales) || 0);
        const capLitros = Number(d.capacidadLitros) || 0;
        const outFromMix = outByTank.get(d.id) || 0;
        const inFromMix = d.id === targetTankId ? totalMixedLiters : 0;
        const mermaHere = d.id === elab.depositoOrigenId ? mermaOut : 0;

        if (outFromMix === 0 && inFromMix === 0 && mermaHere === 0) {
          return d;
        }

        const netDelta = inFromMix - outFromMix - mermaHere;

        if (sign === 1) {
          const remainingOwnLiters = cleanTankLiters(Math.max(0, currLitros - outFromMix - mermaHere));
          const rawNewLitros = cleanTankLiters(Math.max(0, currLitros + netDelta));
          const newLitros = capLitros > 0 ? Math.min(capLitros, rawNewLitros) : rawNewLitros;

          let newVarieties: Deposito['variedades'] = [];
          if (newLitros > 0) {
            if (d.id === targetTankId && inFromMix > 0) {
              const ownScaled =
                remainingOwnLiters > 0
                  ? scaleTankVarietiesForNewLiters(d.variedades, remainingOwnLiters)
                  : [];
              const combined = mergeTransferredVarieties(
                ownScaled,
                incomingBlendVarieties,
                elab.porcentajesVariedades,
                inFromMix
              );
              newVarieties = scaleTankVarietiesForNewLiters(combined, newLitros);
            } else {
              newVarieties = scaleTankVarietiesForNewLiters(d.variedades, newLitros);
            }
          }

          const newEstado: Deposito['estado'] =
            newLitros <= 0
              ? 'Vacío'
              : d.id === targetTankId
              ? d.tipoRecipiente.includes('Barrica')
                ? 'Crianza en madera'
                : 'Estabilización / Reposo'
              : d.estado;

          const newVinoNombre =
            newLitros <= 0
              ? ''
              : d.id === targetTankId
              ? elab.identificacionVino?.trim() ||
                (remainingOwnLiters > 0 ? d.vinoNombre : '') ||
                origTankBefore?.vinoNombre ||
                ''
              : d.vinoNombre || '';

          return {
            ...d,
            litrosActuales: newLitros,
            anoCosecha: d.id === targetTankId ? elab.anada || d.anoCosecha : d.anoCosecha,
            vinoNombre: newVinoNombre,
            variedades: newVarieties,
            estado: newEstado,
            ultimaOperacion:
              d.id === targetTankId
                ? `${elab.operacionRealizada} (${validMix.map((c) => c.depositoId).join('+')})`
                : `Aporte a ${elab.operacionRealizada} -> Dep. ${targetTankId}`,
            fechaUltimaOperacion: elab.fecha,
          };
        }

        // sign === -1 (reversal)
        const rawRestored = cleanTankLiters(Math.max(0, currLitros - netDelta));
        const restoredLitros = capLitros > 0 ? Math.min(capLitros, rawRestored) : rawRestored;
        const baseOwnVars =
          currLitros > 0 ? scaleTankVarietiesForNewLiters(d.variedades, currLitros) : [];
        const fallbackSourceVars =
          elab.porcentajesVariedades && elab.porcentajesVariedades.length > 0
            ? undefined
            : targetTankBefore?.variedades;
        const restoredVarieties =
          restoredLitros <= 0
            ? []
            : outFromMix > 0 || mermaHere > 0
            ? scaleTankVarietiesForNewLiters(
                mergeTransferredVarieties(
                  baseOwnVars,
                  fallbackSourceVars,
                  elab.porcentajesVariedades,
                  outFromMix + mermaHere
                ),
                restoredLitros
              )
            : scaleTankVarietiesForNewLiters(baseOwnVars, restoredLitros);

        const restoredVinoNombre =
          restoredLitros <= 0
            ? ''
            : d.vinoNombre?.trim() ||
              targetTankBefore?.vinoNombre?.trim() ||
              elab.identificacionVino?.trim() ||
              '';
        const restoredEstado: Deposito['estado'] =
          restoredLitros <= 0
            ? 'Vacío'
            : d.estado === 'Vacío'
            ? 'Estabilización / Reposo'
            : d.estado;
        const latest = remainingCtx
          ? recomputeTankLatestOp(
              d.id,
              remainingCtx.entradas,
              remainingCtx.elaboraciones,
              remainingCtx.embotellados,
              restoredLitros
            )
          : { ultimaOperacion: d.ultimaOperacion, fechaUltimaOperacion: d.fechaUltimaOperacion };

        return {
          ...d,
          litrosActuales: restoredLitros,
          variedades: restoredVarieties,
          vinoNombre: restoredVinoNombre,
          estado: restoredEstado,
          ultimaOperacion: latest.ultimaOperacion,
          fechaUltimaOperacion: latest.fechaUltimaOperacion,
        };
      });
    }

    const deductedFromOrigin =
      (isTransferOut || isLegacyLossOut ? elab.cantidadLitros : 0) + mermaOut;

    return currentDepositos.map((d) => {
      const currLitros = cleanTankLiters(Number(d.litrosActuales) || 0);
      const capLitros = Number(d.capacidadLitros) || 0;

      if (d.id === elab.depositoOrigenId) {
        if (sign === 1) {
          const newLitros =
            deductedFromOrigin > 0
              ? cleanTankLiters(Math.max(0, currLitros - deductedFromOrigin))
              : currLitros;

          const newVarieties =
            newLitros <= 0
              ? []
              : deductedFromOrigin > 0
              ? scaleTankVarietiesForNewLiters(d.variedades, newLitros)
              : d.variedades.length > 0
              ? scaleTankVarietiesForNewLiters(d.variedades, newLitros)
              : elab.porcentajesVariedades.map((v) => ({
                  variedad: v.variedad,
                  litros: Math.round((newLitros * v.porcentaje) / 100),
                  porcentaje: v.porcentaje,
                }));

          let newEstado: Deposito['estado'] = d.estado;
          if (elab.operacionRealizada.includes('Crianza')) {
            newEstado = 'Crianza sobre lías';
          } else if (
            elab.operacionRealizada === 'Fin FA' ||
            elab.operacionRealizada === 'Descube/Prensado' ||
            elab.operacionRealizada.toLowerCase().includes('trasiego')
          ) {
            newEstado = 'Estabilización / Reposo';
          } else if (
            elab.operacionRealizada.includes('embotellar') ||
            elab.operacionRealizada.includes('abrillantado')
          ) {
            newEstado = 'Listo para embotellar';
          } else if (d.estado === 'Vacío' && newLitros > 0) {
            newEstado = 'Estabilización / Reposo';
          }

          const newVinoNombre =
            newLitros <= 0
              ? ''
              : elab.destinoTipo === 'mismo_deposito' && elab.identificacionVino?.trim()
              ? elab.identificacionVino.trim()
              : d.vinoNombre || '';

          return {
            ...d,
            litrosActuales: newLitros,
            variedades: newVarieties,
            estado: newLitros <= 0 ? ('Vacío' as const) : newEstado,
            vinoNombre: newVinoNombre,
            ultimaOperacion:
              mermaOut > 0
                ? `${elab.operacionRealizada} (Merma ${mermaOut} L)`
                : elab.operacionRealizada,
            fechaUltimaOperacion: elab.fecha,
          };
        }

        // sign === -1 (reversal)
        const restoredLitros =
          deductedFromOrigin > 0
            ? cleanTankLiters(
                capLitros > 0
                  ? Math.min(capLitros, currLitros + deductedFromOrigin)
                  : currLitros + deductedFromOrigin
              )
            : currLitros;
        const baseOwnVars =
          currLitros > 0 ? scaleTankVarietiesForNewLiters(d.variedades, currLitros) : [];
        const fallbackSourceVars =
          elab.porcentajesVariedades && elab.porcentajesVariedades.length > 0
            ? undefined
            : destTankBefore?.variedades;
        const restoredVarieties =
          restoredLitros <= 0
            ? []
            : deductedFromOrigin > 0
            ? scaleTankVarietiesForNewLiters(
                mergeTransferredVarieties(
                  baseOwnVars,
                  fallbackSourceVars,
                  elab.porcentajesVariedades,
                  deductedFromOrigin
                ),
                restoredLitros
              )
            : baseOwnVars;
        const restoredVinoNombre =
          restoredLitros <= 0
            ? ''
            : d.vinoNombre?.trim() ||
              destTankBefore?.vinoNombre?.trim() ||
              elab.identificacionVino?.trim() ||
              '';
        const restoredEstado: Deposito['estado'] =
          restoredLitros <= 0
            ? 'Vacío'
            : d.estado === 'Vacío'
            ? 'Estabilización / Reposo'
            : d.estado;
        const latest = remainingCtx
          ? recomputeTankLatestOp(
              d.id,
              remainingCtx.entradas,
              remainingCtx.elaboraciones,
              remainingCtx.embotellados,
              restoredLitros
            )
          : { ultimaOperacion: d.ultimaOperacion, fechaUltimaOperacion: d.fechaUltimaOperacion };

        return {
          ...d,
          litrosActuales: restoredLitros,
          variedades: restoredVarieties,
          estado: restoredEstado,
          vinoNombre: restoredVinoNombre,
          ultimaOperacion: latest.ultimaOperacion,
          fechaUltimaOperacion: latest.fechaUltimaOperacion,
        };
      }

      if (isTransferOut && d.id === elab.depositoDestinoId) {
        if (sign === 1) {
          const addedTotal = cleanTankLiters(currLitros + elab.cantidadLitros);
          const newLitros = capLitros > 0 ? Math.min(capLitros, addedTotal) : addedTotal;
          // Crucial: if destination tank was empty, discard any stale leftover varieties completely
          const cleanDestBase =
            currLitros > 0 ? scaleTankVarietiesForNewLiters(d.variedades, currLitros) : [];
          const cleanOrigVars =
            origTankBefore && cleanTankLiters(Number(origTankBefore.litrosActuales) || 0) > 0
              ? origTankBefore.variedades
              : undefined;
          const newVarieties = mergeTransferredVarieties(
            cleanDestBase,
            cleanOrigVars,
            elab.porcentajesVariedades,
            elab.cantidadLitros
          );
          const destEstado: Deposito['estado'] = d.tipoRecipiente.includes('Barrica')
            ? 'Crianza en madera'
            : 'Estabilización / Reposo';
          const destVinoNombre =
            elab.identificacionVino?.trim() ||
            origTankBefore?.vinoNombre?.trim() ||
            (currLitros > 0 ? d.vinoNombre : '') ||
            '';

          return {
            ...d,
            litrosActuales: newLitros,
            anoCosecha: elab.anada || d.anoCosecha,
            vinoNombre: destVinoNombre,
            variedades: newVarieties,
            estado: destEstado,
            ultimaOperacion: `Recepción ${elab.operacionRealizada} desde ${elab.depositoOrigenId}`,
            fechaUltimaOperacion: elab.fecha,
          };
        }

        // sign === -1 (reversal)
        const reducedLitros = cleanTankLiters(Math.max(0, currLitros - elab.cantidadLitros));
        const reducedVarieties =
          reducedLitros <= 0 ? [] : scaleTankVarietiesForNewLiters(d.variedades, reducedLitros);
        const latest = remainingCtx
          ? recomputeTankLatestOp(
              d.id,
              remainingCtx.entradas,
              remainingCtx.elaboraciones,
              remainingCtx.embotellados,
              reducedLitros
            )
          : { ultimaOperacion: d.ultimaOperacion, fechaUltimaOperacion: d.fechaUltimaOperacion };

        return {
          ...d,
          litrosActuales: reducedLitros,
          variedades: reducedVarieties,
          vinoNombre: reducedLitros <= 0 ? '' : d.vinoNombre,
          estado: reducedLitros <= 0 ? ('Vacío' as const) : d.estado,
          ultimaOperacion: latest.ultimaOperacion,
          fechaUltimaOperacion: latest.fechaUltimaOperacion,
        };
      }

      return d;
    });
  };

  const buildElaboracionFromEntradaUva = (entrada: EntradaUva): ElaboracionRegistro => {
    const tipoVino =
      entrada.tipoVino ||
      inferTipoVinoFromVarieties(entrada.desgloseVariedades, entrada.parcelaNombre);
    const totalKg =
      entrada.kgTotales ||
      entrada.desgloseVariedades.reduce((sum, v) => sum + (v.kg || 0), 0) ||
      1;
    const porcentajesVariedades = entrada.desgloseVariedades.map((v) => ({
      variedad: v.variedad,
      porcentaje: Math.round(((v.kg || 0) / totalKg) * 100),
    }));
    const anada = entrada.anada || Number(entrada.fecha.slice(0, 4));
    const isTinto = tipoVino === 'Tinto';
    const kgRaspon = Math.round(totalKg * 0.04 * 100) / 100;
    const kgPasta = Math.round(totalKg * 0.96 * 100) / 100;
    const litrosMosto = getEntradaLiters(entrada);

    return {
      id: `ELAB-VEND-${entrada.id}`,
      fecha: entrada.fecha,
      depositoOrigenId: entrada.depositoDestinoId,
      depositoDestinoId: entrada.depositoDestinoId,
      destinoTipo: 'mismo_deposito',
      cantidadLitros: isTinto ? kgPasta : litrosMosto,
      operacionRealizada: isTinto
        ? 'Encubado pasta (Despalillado)'
        : 'Entrada mosto (Prensa)',
      tipoVino,
      anada,
      gradoAlcoholico: entrada.gradoBaboBaume,
      porcentajesVariedades,
      identificacionVino: entrada.identificacionVino?.trim() || undefined,
      observaciones: isTinto
        ? `Origen: Despalillado (-4% raspón: ${kgRaspon} kg) · ${kgPasta} kg pasta · Vendimia ${entrada.id} (${entrada.parcelaNombre})`
        : `Procedencia: Prensa · ${litrosMosto} L mosto · Vendimia ${entrada.id} (${entrada.parcelaNombre})`,
      fechaRegistro: entrada.fechaRegistro || new Date().toISOString(),
    };
  };

  const addEntradasUvaBatch = (
    base: Omit<
      EntradaUva,
      | 'id'
      | 'fechaRegistro'
      | 'depositoDestinoId'
      | 'litrosMosto'
      | 'kgTotales'
      | 'desgloseVariedades'
      | 'tipoRecipiente'
      | 'identificacionVino'
      | 'rendimientoRealPorcentaje'
    >,
    baseKgTotales: number,
    baseDesgloseVariedades: EntradaUva['desgloseVariedades'],
    allocations: EntradaDestinoAllocation[]
  ): EntradaUva[] => {
    if (allocations.length === 0) return [];
    const live = getLiveState();
    const year = new Date().getFullYear();
    const totalMostoAlloc = allocations.reduce((sum, a) => sum + (Number(a.litrosMosto) || 0), 0);

    let runningEntradas = [...live.entradasUva];
    let runningElabs = [...live.elaboraciones];
    let runningDepositos = [...live.depositos];
    let runningAppccLd = [...live.appccLimpieza];
    let runningAppccRes = [...live.appccResiduos];
    let runningAeatMp = [...live.aeatMateriasPrimas];
    let runningAeatPe = [...live.aeatProductoElaborado];
    let runningMrL1Entradas = [...live.mrL1Entradas];
    let runningMrL5Procesos = [...live.mrL5Procesos];

    const createdEntradas: EntradaUva[] = [];
    const createdElabIds: string[] = [];
    const createdResIds: string[] = [];
    const createdLdIds: string[] = [];
    const responsableAppcc = live.bodegaConfig.responsableTecnico || 'Héctor Pérez Formoso';

    let remainingKg = Math.round(baseKgTotales * 100) / 100;
    const remainingVars = baseDesgloseVariedades.map((v) => ({ ...v }));

    allocations.forEach((alloc, idx) => {
      const isLast = idx === allocations.length - 1;
      const ratio =
        allocations.length === 1
          ? 1
          : totalMostoAlloc > 0
          ? (Number(alloc.litrosMosto) || 0) / totalMostoAlloc
          : 1 / allocations.length;

      const allocKg = isLast
        ? Math.max(0, Math.round(remainingKg * 100) / 100)
        : Math.max(0, Math.round(baseKgTotales * ratio * 100) / 100);
      remainingKg = Math.max(0, Math.round((remainingKg - allocKg) * 100) / 100);

      const allocDesglose = baseDesgloseVariedades.map((v, vIdx) => {
        if (isLast) {
          return {
            variedad: v.variedad,
            kg: Math.max(0, Math.round(remainingVars[vIdx].kg * 100) / 100),
          };
        }
        const partKg = Math.max(0, Math.round(v.kg * ratio * 100) / 100);
        remainingVars[vIdx].kg = Math.max(0, Math.round((remainingVars[vIdx].kg - partKg) * 100) / 100);
        return { variedad: v.variedad, kg: partKg };
      });

      const destDep = runningDepositos.find((d) => d.id === alloc.depositoDestinoId);
      const tipoRecipiente = alloc.tipoRecipiente || destDep?.tipoRecipiente || 'Inox';
      const litrosMosto = Number(alloc.litrosMosto) || 0;
      const rendPct =
        allocKg > 0 ? Number(((litrosMosto / allocKg) * 100).toFixed(1)) : 0;

      const newId = getNextSeqId(runningEntradas, `ENT-${year}-`, 3);
      const newEntrada: EntradaUva = {
        ...base,
        id: newId,
        depositoDestinoId: alloc.depositoDestinoId,
        kgTotales: allocKg,
        desgloseVariedades: allocDesglose,
        litrosMosto,
        rendimientoRealPorcentaje: rendPct,
        tipoRecipiente,
        identificacionVino: alloc.identificacionVino?.trim() || undefined,
        fechaRegistro: new Date().toISOString(),
      };

      createdEntradas.push(newEntrada);
      runningEntradas = [newEntrada, ...runningEntradas];

      const tipoVinoEntrada =
        newEntrada.tipoVino ||
        inferTipoVinoFromVarieties(newEntrada.desgloseVariedades, newEntrada.parcelaNombre);

      runningDepositos = runningDepositos.map((d) => {
        if (d.id === newEntrada.depositoDestinoId) {
          const addedLiters = getEntradaLiters(newEntrada);
          const cap = Number(d.capacidadLitros) || 0;
          const curr = cleanTankLiters(Number(d.litrosActuales) || 0);
          const newTotalLiters =
            cap > 0
              ? Math.min(cap, cleanTankLiters(curr + addedLiters))
              : cleanTankLiters(curr + addedLiters);
          const cleanBaseVars =
            curr > 0 ? scaleTankVarietiesForNewLiters(d.variedades, curr) : [];
          const updatedVars = adjustTankVarieties(
            cleanBaseVars,
            newEntrada.desgloseVariedades,
            newEntrada.kgTotales,
            addedLiters,
            1
          );
          return {
            ...d,
            litrosActuales: newTotalLiters,
            anoCosecha: newEntrada.anada || d.anoCosecha,
            vinoNombre: newEntrada.identificacionVino?.trim() || (curr > 0 ? d.vinoNombre : '') || '',
            estado:
              curr <= 0 || d.estado === 'Vacío'
                ? ((tipoVinoEntrada === 'Tinto'
                    ? 'Maceración / Vendimia'
                    : 'Fermentación Alcohólica') as Deposito['estado'])
                : d.estado,
            variedades: updatedVars,
            ultimaOperacion: `Entrada uva vendimia (${newEntrada.kgTotales} kg)`,
            fechaUltimaOperacion: newEntrada.fecha,
          };
        }
        return d;
      });

      if (newEntrada.depositoDestinoId) {
        const linkedElab = buildElaboracionFromEntradaUva(newEntrada);
        runningElabs = [linkedElab, ...runningElabs];
        createdElabIds.push(linkedElab.id);
      }

      const autoLd = buildLimpiezaForEntradaUva(newEntrada, responsableAppcc);
      runningAppccLd = runningAppccLd.map((existing) => {
        const sameSlot = autoLd.find(
          (n) =>
            n.fecha === existing.fecha &&
            n.zonaEquipo.toUpperCase() === existing.zonaEquipo.toUpperCase()
        );
        if (
          sameSlot &&
          existing.origenAutomatico === 'Vendimia' &&
          !existing.editadoManualmente &&
          !existing.observaciones?.includes(newEntrada.id)
        ) {
          return {
            ...existing,
            observaciones: existing.observaciones
              ? `${existing.observaciones} · + ${newEntrada.id}: ${newEntrada.parcelaNombre} (${newEntrada.kgTotales} kg) → Dep. ${newEntrada.depositoDestinoId}`
              : sameSlot.observaciones,
          };
        }
        return existing;
      });
      const nuevosLd = autoLd.filter(
        (n) =>
          !runningAppccLd.some(
            (e) =>
              e.fecha === n.fecha &&
              e.zonaEquipo.toUpperCase() === n.zonaEquipo.toUpperCase()
          )
      );
      nuevosLd.forEach((l) => createdLdIds.push(l.id));
      runningAppccLd = [...nuevosLd, ...runningAppccLd];

      const autoResList = buildResiduosForEntradaUva(newEntrada, responsableAppcc);
      autoResList.forEach((r) => createdResIds.push(r.id));
      runningAppccRes = [...autoResList, ...runningAppccRes];

      if (!runningAeatMp.some((r) => r.origenEntradaId === newEntrada.id)) {
        const nextOrder =
          runningAeatMp.reduce((max, r) => Math.max(max, r.numeroOrden), 0) + 1;
        const newRow = buildAeatMateriaPrimaFromEntrada(
          newEntrada,
          nextOrder,
          live.bodegaConfig
        );
        runningAeatMp = [...runningAeatMp, newRow].sort(
          (a, b) => a.numeroOrden - b.numeroOrden
        );
      }

      if (!runningAeatPe.some((r) => r.origenMovimientoId === newEntrada.id)) {
        const newRow = buildAeatProductoFromEntrada(
          newEntrada,
          runningDepositos,
          live.bodegaConfig
        );
        runningAeatPe = recalculateProductoElaboradoBalances([...runningAeatPe, newRow]);
      }

      if (!runningMrL1Entradas.some((r) => r.origenMovimientoId === newEntrada.id)) {
        runningMrL1Entradas = [
          ...runningMrL1Entradas,
          buildMedioRuralL1EntradaFromVendimia(newEntrada),
        ].sort((a, b) => a.data.localeCompare(b.data));
      }

      if (!runningMrL5Procesos.some((r) => r.origenMovimientoId === newEntrada.id)) {
        runningMrL5Procesos = reindexLibro5Procesos([
          ...runningMrL5Procesos,
          buildMedioRuralL5FromEntrada(newEntrada),
        ]);
      }
    });

    currentStateRef.current = {
      ...live,
      entradasUva: runningEntradas,
      elaboraciones: runningElabs,
      depositos: runningDepositos,
      appccLimpieza: runningAppccLd,
      appccResiduos: runningAppccRes,
      aeatMateriasPrimas: runningAeatMp,
      aeatProductoElaborado: runningAeatPe,
      mrL1Entradas: runningMrL1Entradas,
      mrL5Procesos: runningMrL5Procesos,
    };

    setEntradasUva(runningEntradas);
    if (createdElabIds.length > 0) setElaboraciones(runningElabs);
    setDepositos(runningDepositos);
    setAppccLimpieza(runningAppccLd);
    setAppccResiduos(runningAppccRes);
    setAeatMateriasPrimas(runningAeatMp);
    setAeatProductoElaborado(runningAeatPe);
    setMrL1Entradas(runningMrL1Entradas);
    setMrL5Procesos(runningMrL5Procesos);

    if (createdElabIds.length > 0) markRecordsDirty('elaboraciones', createdElabIds);
    markRecordsDirty('appcc_residuos', createdResIds);
    markRecordsDirty('appcc_limpieza', createdLdIds);
    markRecordsDirty('aeat_materias_primas', getChangedRecordIds(live.aeatMateriasPrimas, runningAeatMp));
    markRecordsDirty('aeat_producto_elaborado', getChangedRecordIds(live.aeatProductoElaborado, runningAeatPe));
    markRecordsDirty('mr_l1_entradas', getChangedRecordIds(live.mrL1Entradas, runningMrL1Entradas));
    markRecordsDirty('mr_l5_procesos', getChangedRecordIds(live.mrL5Procesos, runningMrL5Procesos));

    return createdEntradas;
  };

  const addEntradaUva = (entradaData: Omit<EntradaUva, 'id' | 'fechaRegistro'>): EntradaUva => {
    const {
      depositoDestinoId,
      litrosMosto,
      kgTotales,
      desgloseVariedades,
      tipoRecipiente,
      identificacionVino,
      rendimientoRealPorcentaje: _rend,
      ...base
    } = entradaData;
    const created = addEntradasUvaBatch(
      base,
      kgTotales,
      desgloseVariedades,
      [
        {
          depositoDestinoId,
          litrosMosto,
          tipoRecipiente,
          identificacionVino,
        },
      ]
    );
    return created[0];
  };

  const updateEntradaUva = (id: string, updated: Partial<EntradaUva>) => {
    const live = getLiveState();
    const existing = live.entradasUva.find((e) => e.id === id);
    if (!existing) return;

    const mergedEntrada: EntradaUva = { ...existing, ...updated };
    const nextEntradas = live.entradasUva.map((e) => (e.id === id ? mergedEntrada : e));

    // Recalculate tank volume & varieties coherently (same tank or tank transfer)
    const oldLiters = getEntradaLiters(existing);
    const newLiters = getEntradaLiters(mergedEntrada);
    const tankChanged = existing.depositoDestinoId !== mergedEntrada.depositoDestinoId;
    const litersOrVarietiesChanged =
      oldLiters !== newLiters ||
      existing.kgTotales !== mergedEntrada.kgTotales ||
      JSON.stringify(existing.desgloseVariedades) !== JSON.stringify(mergedEntrada.desgloseVariedades);

    let nextDepositos = live.depositos;
    if (tankChanged || litersOrVarietiesChanged || updated.identificacionVino !== undefined) {
      nextDepositos = live.depositos.map((d) => {
        if (tankChanged) {
          if (d.id === existing.depositoDestinoId) {
            const reducedLiters = cleanTankLiters(Math.max(0, (Number(d.litrosActuales) || 0) - oldLiters));
            return {
              ...d,
              litrosActuales: reducedLiters,
              estado: reducedLiters <= 0 ? ('Vacío' as const) : d.estado,
              vinoNombre: reducedLiters <= 0 ? '' : d.vinoNombre,
              variedades:
                reducedLiters <= 0
                  ? []
                  : adjustTankVarieties(
                      d.variedades,
                      existing.desgloseVariedades,
                      existing.kgTotales,
                      oldLiters,
                      -1
                    ),
            };
          }
          if (d.id === mergedEntrada.depositoDestinoId) {
            const currDest = cleanTankLiters(Number(d.litrosActuales) || 0);
            const cap = Number(d.capacidadLitros) || 0;
            const addedRaw = cleanTankLiters(currDest + newLiters);
            const addedTotal = cap > 0 ? Math.min(cap, addedRaw) : addedRaw;
            const cleanBaseVars =
              currDest > 0 ? scaleTankVarietiesForNewLiters(d.variedades, currDest) : [];
            return {
              ...d,
              litrosActuales: addedTotal,
              anoCosecha: mergedEntrada.anada || d.anoCosecha,
              vinoNombre:
                mergedEntrada.identificacionVino?.trim() || (currDest > 0 ? d.vinoNombre : '') || '',
              estado: currDest <= 0 || d.estado === 'Vacío' ? ('Fermentación Alcohólica' as const) : d.estado,
              variedades: adjustTankVarieties(
                cleanBaseVars,
                mergedEntrada.desgloseVariedades,
                mergedEntrada.kgTotales,
                newLiters,
                1
              ),
              ultimaOperacion: `Entrada uva vendimia (${mergedEntrada.kgTotales} kg)`,
              fechaUltimaOperacion: mergedEntrada.fecha,
            };
          }
          return d;
        }

        if (d.id === mergedEntrada.depositoDestinoId) {
          const delta = newLiters - oldLiters;
          const cap = Number(d.capacidadLitros) || 0;
          const rawNext = cleanTankLiters(Math.max(0, (Number(d.litrosActuales) || 0) + delta));
          const nextLiters = cap > 0 ? Math.min(cap, rawNext) : rawNext;
          const afterSub = adjustTankVarieties(
            d.variedades,
            existing.desgloseVariedades,
            existing.kgTotales,
            oldLiters,
            -1
          );
          const afterAdd =
            nextLiters <= 0
              ? []
              : adjustTankVarieties(
                  afterSub,
                  mergedEntrada.desgloseVariedades,
                  mergedEntrada.kgTotales,
                  newLiters,
                  1
                );
          return {
            ...d,
            litrosActuales: nextLiters,
            anoCosecha: mergedEntrada.anada || d.anoCosecha,
            vinoNombre:
              nextLiters <= 0
                ? ''
                : mergedEntrada.identificacionVino?.trim() || d.vinoNombre || '',
            estado:
              nextLiters <= 0
                ? ('Vacío' as const)
                : d.estado === 'Vacío'
                ? ('Fermentación Alcohólica' as const)
                : d.estado,
            variedades: afterAdd,
            ultimaOperacion: `Entrada uva vendimia (${mergedEntrada.kgTotales} kg)`,
            fechaUltimaOperacion: mergedEntrada.fecha,
          };
        }
        return d;
      });
    }

    // Keep linked Elaboración in sync WITHOUT overwriting user-customized elaboration dates or IDs
    const linkedElabId = `ELAB-VEND-${id}`;
    const existingLinkedElab = live.elaboraciones.find((el) => el.id === linkedElabId);
    const rebuiltLinkedElab = mergedEntrada.depositoDestinoId
      ? buildElaboracionFromEntradaUva(mergedEntrada)
      : null;
    const nextElabs = rebuiltLinkedElab
      ? existingLinkedElab
        ? live.elaboraciones.map((el) => {
            if (el.id !== linkedElabId) return el;
            const userEditedFecha = Boolean(el.fecha && el.fecha !== existing.fecha);
            return {
              ...rebuiltLinkedElab,
              fecha: userEditedFecha ? el.fecha : rebuiltLinkedElab.fecha,
              identificacionVino:
                updated.identificacionVino !== undefined
                  ? updated.identificacionVino?.trim() || undefined
                  : el.identificacionVino || rebuiltLinkedElab.identificacionVino,
              gradoAlcoholico:
                el.gradoAlcoholico !== undefined && el.gradoAlcoholico !== existing.gradoBaboBaume
                  ? el.gradoAlcoholico
                  : rebuiltLinkedElab.gradoAlcoholico,
              densidad: el.densidad,
              temperaturaC: el.temperaturaC,
              sulfurosoLibre: el.sulfurosoLibre,
              cantidadSulfitado: el.cantidadSulfitado,
              detalleCorreccion: el.detalleCorreccion,
              observaciones:
                el.observaciones &&
                !el.observaciones.startsWith('Origen: Despalillado') &&
                !el.observaciones.startsWith('Procedencia: Prensa')
                  ? el.observaciones
                  : rebuiltLinkedElab.observaciones,
              fechaRegistro: el.fechaRegistro,
            };
          })
        : [rebuiltLinkedElab, ...live.elaboraciones]
      : live.elaboraciones.filter((el) => el.id !== linkedElabId);

    const responsableAppcc = live.bodegaConfig.responsableTecnico || 'Héctor Pérez Formoso';
    const rebuiltLd = buildLimpiezaForEntradaUva(mergedEntrada, responsableAppcc);
    const cleanedLd = live.appccLimpieza.filter(
      (l) => !(l.referenciaOperacionId === id && !l.editadoManualmente)
    );
    const nuevosLd = rebuiltLd.filter(
      (n) =>
        !cleanedLd.some(
          (e) =>
            e.fecha === n.fecha &&
            e.zonaEquipo.toUpperCase() === n.zonaEquipo.toUpperCase()
        )
    );
    const nextAppccLimpieza = [...nuevosLd, ...cleanedLd];

    const cleanedRes = live.appccResiduos.filter(
      (r) => !(r.referenciaOperacionId === id && !r.editadoManualmente)
    );
    const rebuiltRes = buildResiduosForEntradaUva(mergedEntrada, responsableAppcc);
    const nextAppccResiduos = [...rebuiltRes, ...cleanedRes];

    const nextAeatMp = syncMateriasPrimasWithEntradas(
      live.aeatMateriasPrimas,
      nextEntradas,
      live.bodegaConfig,
      { addMissing: false, updateExisting: true }
    );
    const nextAeatPe = syncProductoElaboradoWithBodega(
      live.aeatProductoElaborado,
      {
        entradasUva: nextEntradas,
        elaboraciones: nextElabs,
        embotellados: live.embotellados,
        salidas: live.salidas,
        depositos: nextDepositos,
        config: live.bodegaConfig,
      },
      { addMissing: false, updateExisting: true }
    );
    const nextMrL1Entradas = syncMedioRuralLibro1(
      live.mrL1Entradas,
      live.mrL1Salidas,
      {
        entradasUva: nextEntradas,
        elaboraciones: nextElabs,
        embotellados: live.embotellados,
        depositos: nextDepositos,
      },
      { addMissing: false, updateExisting: true }
    ).entradas;
    const nextMrL5Procesos = syncMedioRuralLibro5(
      live.mrL5Procesos,
      {
        entradasUva: nextEntradas,
        elaboraciones: nextElabs,
        depositos: nextDepositos,
      },
      { addMissing: false, updateExisting: true }
    );

    currentStateRef.current = {
      ...live,
      entradasUva: nextEntradas,
      elaboraciones: nextElabs,
      depositos: nextDepositos,
      appccLimpieza: nextAppccLimpieza,
      appccResiduos: nextAppccResiduos,
      aeatMateriasPrimas: nextAeatMp,
      aeatProductoElaborado: nextAeatPe,
      mrL1Entradas: nextMrL1Entradas,
      mrL5Procesos: nextMrL5Procesos,
    };

    setEntradasUva(nextEntradas);
    setElaboraciones(nextElabs);
    if (nextDepositos !== live.depositos) {
      setDepositos(nextDepositos);
    }
    setAppccLimpieza(nextAppccLimpieza);
    setAppccResiduos(nextAppccResiduos);
    setAeatMateriasPrimas(nextAeatMp);
    setAeatProductoElaborado(nextAeatPe);
    setMrL1Entradas(nextMrL1Entradas);
    setMrL5Procesos(nextMrL5Procesos);

    markRecordsDirty('elaboraciones', getChangedRecordIds(live.elaboraciones, nextElabs));
    markRecordsDirty('appcc_residuos', getChangedRecordIds(live.appccResiduos, nextAppccResiduos));
    markRecordsDirty('appcc_limpieza', getChangedRecordIds(live.appccLimpieza, nextAppccLimpieza));
    markRecordsDirty('aeat_materias_primas', getChangedRecordIds(live.aeatMateriasPrimas, nextAeatMp));
    markRecordsDirty('aeat_producto_elaborado', getChangedRecordIds(live.aeatProductoElaborado, nextAeatPe));
    markRecordsDirty('mr_l1_entradas', getChangedRecordIds(live.mrL1Entradas, nextMrL1Entradas));
    markRecordsDirty('mr_l5_procesos', getChangedRecordIds(live.mrL5Procesos, nextMrL5Procesos));
  };

  const deleteEntradaUva = (id: string): boolean => {
    const live = getLiveState();
    const entrada = live.entradasUva.find((e) => e.id === id);
    if (!entrada) return false;

    const nextEntradas = live.entradasUva.filter((e) => e.id !== id);
    const nextElabs = live.elaboraciones.filter((el) => el.id !== `ELAB-VEND-${id}`);

    const removedLiters = getEntradaLiters(entrada);
    const nextDepositos = entrada.depositoDestinoId
      ? live.depositos.map((d) => {
          if (d.id === entrada.depositoDestinoId) {
            const newLiters = cleanTankLiters(Math.max(0, (Number(d.litrosActuales) || 0) - removedLiters));
            const latest = recomputeTankLatestOp(
              d.id,
              nextEntradas,
              nextElabs,
              live.embotellados,
              newLiters
            );
            return {
              ...d,
              litrosActuales: newLiters,
              estado: newLiters <= 0 ? ('Vacío' as const) : d.estado,
              vinoNombre: newLiters <= 0 ? '' : d.vinoNombre,
              variedades:
                newLiters <= 0
                  ? []
                  : adjustTankVarieties(
                      d.variedades,
                      entrada.desgloseVariedades,
                      entrada.kgTotales,
                      removedLiters,
                      -1
                    ),
              ultimaOperacion: latest.ultimaOperacion,
              fechaUltimaOperacion: latest.fechaUltimaOperacion,
            };
          }
          return d;
        })
      : live.depositos;

    const nextAppccLimpieza = live.appccLimpieza.filter(
      (l) => !(l.referenciaOperacionId === id && !l.editadoManualmente)
    );
    const nextAppccResiduos = live.appccResiduos.filter(
      (r) => !(r.referenciaOperacionId === id && !r.editadoManualmente)
    );
    const nextAeatMp = live.aeatMateriasPrimas.filter(
      (r) => !(r.origenEntradaId === id && !r.editadoManualmente)
    );
    const nextAeatPe = recalculateProductoElaboradoBalances(
      live.aeatProductoElaborado.filter((r) => !(r.origenMovimientoId === id && !r.editadoManualmente))
    );
    const nextMrL1Entradas = live.mrL1Entradas.filter(
      (r) => !(r.origenMovimientoId === id && !r.editadoManualmente)
    );
    const nextMrL5Procesos = reindexLibro5Procesos(
      live.mrL5Procesos.filter((r) => !(r.origenMovimientoId === id && !r.editadoManualmente))
    );

    currentStateRef.current = {
      ...live,
      depositos: nextDepositos,
      entradasUva: nextEntradas,
      elaboraciones: nextElabs,
      appccLimpieza: nextAppccLimpieza,
      appccResiduos: nextAppccResiduos,
      aeatMateriasPrimas: nextAeatMp,
      aeatProductoElaborado: nextAeatPe,
      mrL1Entradas: nextMrL1Entradas,
      mrL5Procesos: nextMrL5Procesos,
    };

    if (nextDepositos !== live.depositos) setDepositos(nextDepositos);
    setEntradasUva(nextEntradas);
    setElaboraciones(nextElabs);
    setAppccLimpieza(nextAppccLimpieza);
    setAppccResiduos(nextAppccResiduos);
    setAeatMateriasPrimas(nextAeatMp);
    setAeatProductoElaborado(nextAeatPe);
    setMrL1Entradas(nextMrL1Entradas);
    setMrL5Procesos(nextMrL5Procesos);
    return true;
  };

  // CRUD: Elaboración
  const addElaboracionMulti = (
    base: Omit<
      ElaboracionRegistro,
      'id' | 'fechaRegistro' | 'depositoDestinoId' | 'cantidadLitros' | 'identificacionVino'
    >,
    destinos: ElaboracionDestinoItem[]
  ): ElaboracionRegistro[] => {
    if (destinos.length === 0) return [];
    const live = getLiveState();
    const year = new Date().getFullYear();

    let runningElabs = [...live.elaboraciones];
    let runningDepositos = [...live.depositos];
    let runningAppccLd = [...live.appccLimpieza];
    let runningAppccRes = [...live.appccResiduos];
    let runningAeatPe = [...live.aeatProductoElaborado];
    let runningMrL1Entradas = [...live.mrL1Entradas];
    let runningMrL1Salidas = [...live.mrL1Salidas];
    let runningMrL3Movimientos = [...live.mrL3Movimientos];
    let runningMrL4Practicas = [...live.mrL4Practicas];
    let runningMrL5Procesos = [...live.mrL5Procesos];

    const createdElabs: ElaboracionRegistro[] = [];
    const createdLdIds: string[] = [];
    const createdResIds: string[] = [];
    const responsableAppcc = live.bodegaConfig.responsableTecnico || 'Héctor Pérez Formoso';

    const totalDestLitros = destinos.reduce((sum, d) => sum + (Number(d.cantidadLitros) || 0), 0);

    destinos.forEach((dest, idx) => {
      const newId = getNextSeqId(runningElabs, `ELAB-${year}-`, 3);
      const destRatio =
        destinos.length === 1
          ? 1
          : totalDestLitros > 0
          ? (Number(dest.cantidadLitros) || 0) / totalDestLitros
          : 1 / destinos.length;
      const scaledMix =
        base.mezclaComponentes && base.mezclaComponentes.length > 0
          ? base.mezclaComponentes.map((c) => ({
              depositoId: c.depositoId,
              litros: Math.round(Number(c.litros) * destRatio * 100) / 100,
            }))
          : undefined;
      const effectiveOrigenId =
        scaledMix && scaledMix.length > 0
          ? scaledMix.some((c) => c.depositoId === base.depositoOrigenId)
            ? base.depositoOrigenId
            : scaledMix[0].depositoId
          : base.depositoOrigenId;
      const newElab: ElaboracionRegistro = {
        ...base,
        id: newId,
        depositoOrigenId: effectiveOrigenId,
        depositoDestinoId:
          base.destinoTipo === 'deposito' ? dest.depositoDestinoId : effectiveOrigenId,
        cantidadLitros: Number(dest.cantidadLitros) || 0,
        mermaLitros: idx === 0 ? base.mermaLitros : undefined,
        mezclaComponentes: scaledMix,
        identificacionVino: dest.identificacionVino?.trim() || undefined,
        fechaRegistro: new Date().toISOString(),
      };

      createdElabs.push(newElab);
      runningElabs = [newElab, ...runningElabs];
      runningDepositos = applyElaboracionToTanks(runningDepositos, newElab, 1);

      const autoLd = buildLimpiezaForElaboracion(newElab, responsableAppcc);
      const nuevosLd = autoLd.filter(
        (n) =>
          !runningAppccLd.some(
            (e) =>
              e.fecha === n.fecha &&
              e.zonaEquipo.toUpperCase() === n.zonaEquipo.toUpperCase()
          )
      );
      nuevosLd.forEach((l) => createdLdIds.push(l.id));
      runningAppccLd = [...nuevosLd, ...runningAppccLd];

      const autoRes = buildResiduoForElaboracion(
        newElab,
        live.entradasUva,
        runningElabs,
        responsableAppcc
      );
      if (autoRes) {
        createdResIds.push(autoRes.id);
        runningAppccRes = [autoRes, ...runningAppccRes];
      }

      if (
        shouldElaboracionBeInAeat(newElab) &&
        !runningAeatPe.some((r) => r.origenMovimientoId === newElab.id)
      ) {
        const newRow = buildAeatProductoFromElaboracion(
          newElab,
          runningDepositos,
          live.bodegaConfig
        );
        runningAeatPe = recalculateProductoElaboradoBalances([...runningAeatPe, newRow]);
      }

      if (
        shouldElaboracionGenerateL1Entrada(newElab) &&
        !runningMrL1Entradas.some((r) => r.origenMovimientoId === newElab.id)
      ) {
        runningMrL1Entradas = [
          ...runningMrL1Entradas,
          buildMedioRuralL1EntradaFromElab(newElab, runningDepositos),
        ].sort((a, b) => a.data.localeCompare(b.data));
      }

      if (
        shouldElaboracionGenerateL1Salida(newElab) &&
        !runningMrL1Salidas.some((r) => r.origenMovimientoId === newElab.id)
      ) {
        runningMrL1Salidas = [
          ...runningMrL1Salidas,
          buildMedioRuralL1SalidaFromElab(newElab, runningDepositos),
        ].sort((a, b) => a.data.localeCompare(b.data));
      }

      if (
        shouldElaboracionBeInLibro3(newElab) &&
        !runningMrL3Movimientos.some((r) => r.origenMovimientoId === newElab.id)
      ) {
        runningMrL3Movimientos = [
          ...runningMrL3Movimientos,
          buildMedioRuralL3FromElaboracion(newElab, live.bodegaConfig),
        ].sort((a, b) => a.data.localeCompare(b.data));
      }

      if (
        shouldElaboracionBeInLibro4(newElab) &&
        !runningMrL4Practicas.some((r) => r.origenMovimientoId === newElab.id)
      ) {
        runningMrL4Practicas = [
          ...runningMrL4Practicas,
          buildMedioRuralL4FromElaboracion(newElab, runningDepositos),
        ].sort((a, b) => a.data.localeCompare(b.data));
      }

      if (
        shouldElaboracionBeInLibro5(newElab) &&
        !runningMrL5Procesos.some((r) => r.origenMovimientoId === newElab.id)
      ) {
        runningMrL5Procesos = reindexLibro5Procesos([
          ...runningMrL5Procesos,
          buildMedioRuralL5FromElaboracion(newElab, runningDepositos),
        ]);
      }
    });

    currentStateRef.current = {
      ...live,
      elaboraciones: runningElabs,
      depositos: runningDepositos,
      appccLimpieza: runningAppccLd,
      appccResiduos: runningAppccRes,
      aeatProductoElaborado: runningAeatPe,
      mrL1Entradas: runningMrL1Entradas,
      mrL1Salidas: runningMrL1Salidas,
      mrL3Movimientos: runningMrL3Movimientos,
      mrL4Practicas: runningMrL4Practicas,
      mrL5Procesos: runningMrL5Procesos,
    };

    setElaboraciones(runningElabs);
    setDepositos(runningDepositos);
    setAppccLimpieza(runningAppccLd);
    if (createdResIds.length > 0) setAppccResiduos(runningAppccRes);
    setAeatProductoElaborado(runningAeatPe);
    setMrL1Entradas(runningMrL1Entradas);
    setMrL1Salidas(runningMrL1Salidas);
    setMrL3Movimientos(runningMrL3Movimientos);
    setMrL4Practicas(runningMrL4Practicas);
    setMrL5Procesos(runningMrL5Procesos);

    markRecordsDirty('elaboraciones', createdElabs.map((e) => e.id));
    if (createdResIds.length > 0) markRecordsDirty('appcc_residuos', createdResIds);
    markRecordsDirty('appcc_limpieza', createdLdIds);
    markRecordsDirty('aeat_producto_elaborado', getChangedRecordIds(live.aeatProductoElaborado, runningAeatPe));
    markRecordsDirty('mr_l1_entradas', getChangedRecordIds(live.mrL1Entradas, runningMrL1Entradas));
    markRecordsDirty('mr_l1_salidas', getChangedRecordIds(live.mrL1Salidas, runningMrL1Salidas));
    markRecordsDirty('mr_l3_movimientos', getChangedRecordIds(live.mrL3Movimientos, runningMrL3Movimientos));
    markRecordsDirty('mr_l4_practicas', getChangedRecordIds(live.mrL4Practicas, runningMrL4Practicas));
    markRecordsDirty('mr_l5_procesos', getChangedRecordIds(live.mrL5Procesos, runningMrL5Procesos));

    return createdElabs;
  };

  const addElaboracion = (
    elabData: Omit<ElaboracionRegistro, 'id' | 'fechaRegistro'>
  ): ElaboracionRegistro => {
    const { depositoDestinoId, cantidadLitros, identificacionVino, ...base } = elabData;
    const created = addElaboracionMulti(base, [
      {
        depositoDestinoId: depositoDestinoId || elabData.depositoOrigenId,
        cantidadLitros,
        identificacionVino,
      },
    ]);
    return created[0];
  };

  const updateElaboracion = (id: string, updated: Partial<ElaboracionRegistro>) => {
    const live = getLiveState();
    const prevElab = live.elaboraciones.find((el) => el.id === id);
    const nextElabs = live.elaboraciones.map((el) => (el.id === id ? { ...el, ...updated } : el));
    const edited = nextElabs.find((el) => el.id === id);

    let nextDepositos = live.depositos;
    if (prevElab && edited) {
      const afterReverse = applyElaboracionToTanks(live.depositos, prevElab, -1, {
        entradas: live.entradasUva,
        elaboraciones: nextElabs,
        embotellados: live.embotellados,
      });
      nextDepositos = applyElaboracionToTanks(afterReverse, edited, 1);
    }

    let nextAppccLimpieza = live.appccLimpieza;
    let nextAppccResiduos = live.appccResiduos;
    let nextAeatPe = live.aeatProductoElaborado;
    let nextMrL1Entradas = live.mrL1Entradas;
    let nextMrL1Salidas = live.mrL1Salidas;
    let nextMrL3Movimientos = live.mrL3Movimientos;
    let nextMrL4Practicas = live.mrL4Practicas;
    let nextMrL5Procesos = live.mrL5Procesos;

    if (edited) {
      const responsableAppcc = live.bodegaConfig.responsableTecnico || 'Héctor Pérez Formoso';
      const rebuiltLd = buildLimpiezaForElaboracion(edited, responsableAppcc);
      const cleanedLd = live.appccLimpieza.filter(
        (l) => !(l.referenciaOperacionId === id && !l.editadoManualmente)
      );
      const nuevosLd = rebuiltLd.filter(
        (n) =>
          !cleanedLd.some(
            (e) =>
              e.fecha === n.fecha &&
              e.zonaEquipo.toUpperCase() === n.zonaEquipo.toUpperCase()
          )
      );
      nextAppccLimpieza = [...nuevosLd, ...cleanedLd];

      const cleanedRes = live.appccResiduos.filter(
        (r) => !(r.referenciaOperacionId === id && !r.editadoManualmente)
      );
      const rebuiltRes = buildResiduoForElaboracion(
        edited,
        live.entradasUva,
        nextElabs,
        responsableAppcc
      );
      nextAppccResiduos = rebuiltRes ? [rebuiltRes, ...cleanedRes] : cleanedRes;

      const hasRow = live.aeatProductoElaborado.some((r) => r.origenMovimientoId === id);
      if (shouldElaboracionBeInAeat(edited)) {
        if (!hasRow) {
          const newRow = buildAeatProductoFromElaboracion(
            edited,
            nextDepositos,
            live.bodegaConfig
          );
          nextAeatPe = recalculateProductoElaboradoBalances([...live.aeatProductoElaborado, newRow]);
        } else {
          nextAeatPe = syncProductoElaboradoWithBodega(
            live.aeatProductoElaborado,
            {
              entradasUva: live.entradasUva,
              elaboraciones: nextElabs,
              embotellados: live.embotellados,
              salidas: live.salidas,
              depositos: nextDepositos,
              config: live.bodegaConfig,
            },
            { addMissing: false, updateExisting: true }
          );
        }
      } else {
        nextAeatPe = recalculateProductoElaboradoBalances(
          live.aeatProductoElaborado.filter(
            (r) => !(r.origenMovimientoId === id && !r.editadoManualmente)
          )
        );
      }

      const l1Synced = syncMedioRuralLibro1(
        live.mrL1Entradas,
        live.mrL1Salidas,
        {
          entradasUva: live.entradasUva,
          elaboraciones: nextElabs,
          embotellados: live.embotellados,
          depositos: nextDepositos,
        },
        { addMissing: true, updateExisting: true, pruneDeleted: true }
      );
      nextMrL1Entradas = l1Synced.entradas;
      nextMrL1Salidas = l1Synced.salidas;

      nextMrL3Movimientos = syncMedioRuralLibro3(
        live.mrL3Movimientos,
        { elaboraciones: nextElabs, config: live.bodegaConfig },
        { addMissing: true, updateExisting: true, pruneDeleted: true }
      );
      nextMrL4Practicas = syncMedioRuralLibro4(
        live.mrL4Practicas,
        { elaboraciones: nextElabs, depositos: nextDepositos },
        { addMissing: true, updateExisting: true, pruneDeleted: true }
      );
      nextMrL5Procesos = syncMedioRuralLibro5(
        live.mrL5Procesos,
        {
          entradasUva: live.entradasUva,
          elaboraciones: nextElabs,
          depositos: nextDepositos,
        },
        { addMissing: true, updateExisting: true, pruneDeleted: true }
      );
    }

    currentStateRef.current = {
      ...live,
      elaboraciones: nextElabs,
      depositos: nextDepositos,
      appccLimpieza: nextAppccLimpieza,
      appccResiduos: nextAppccResiduos,
      aeatProductoElaborado: nextAeatPe,
      mrL1Entradas: nextMrL1Entradas,
      mrL1Salidas: nextMrL1Salidas,
      mrL3Movimientos: nextMrL3Movimientos,
      mrL4Practicas: nextMrL4Practicas,
      mrL5Procesos: nextMrL5Procesos,
    };

    setElaboraciones(nextElabs);
    if (nextDepositos !== live.depositos) {
      setDepositos(nextDepositos);
    }
    if (edited) {
      setAppccLimpieza(nextAppccLimpieza);
      setAppccResiduos(nextAppccResiduos);
      setAeatProductoElaborado(nextAeatPe);
      setMrL1Entradas(nextMrL1Entradas);
      setMrL1Salidas(nextMrL1Salidas);
      setMrL3Movimientos(nextMrL3Movimientos);
      setMrL4Practicas(nextMrL4Practicas);
      setMrL5Procesos(nextMrL5Procesos);

      markRecordsDirty('depositos', getChangedRecordIds(live.depositos, nextDepositos));
      markRecordsDirty('appcc_limpieza', getChangedRecordIds(live.appccLimpieza, nextAppccLimpieza));
      markRecordsDirty('appcc_residuos', getChangedRecordIds(live.appccResiduos, nextAppccResiduos));
      markRecordsDirty('aeat_producto_elaborado', getChangedRecordIds(live.aeatProductoElaborado, nextAeatPe));
      markRecordsDirty('mr_l1_entradas', getChangedRecordIds(live.mrL1Entradas, nextMrL1Entradas));
      markRecordsDirty('mr_l1_salidas', getChangedRecordIds(live.mrL1Salidas, nextMrL1Salidas));
      markRecordsDirty('mr_l3_movimientos', getChangedRecordIds(live.mrL3Movimientos, nextMrL3Movimientos));
      markRecordsDirty('mr_l4_practicas', getChangedRecordIds(live.mrL4Practicas, nextMrL4Practicas));
      markRecordsDirty('mr_l5_procesos', getChangedRecordIds(live.mrL5Procesos, nextMrL5Procesos));
    }
  };

  const deleteElaboracion = (id: string): boolean => {
    const live = getLiveState();
    const target = live.elaboraciones.find((el) => el.id === id);
    if (!target) return false;

    const nextElabs = live.elaboraciones.filter((el) => el.id !== id);
    const nextDepositos = applyElaboracionToTanks(live.depositos, target, -1, {
      entradas: live.entradasUva,
      elaboraciones: nextElabs,
      embotellados: live.embotellados,
    });

    const nextAppccLimpieza = live.appccLimpieza.filter(
      (l) => !(l.referenciaOperacionId === id && !l.editadoManualmente)
    );
    const nextAppccResiduos = live.appccResiduos.filter(
      (r) => !(r.referenciaOperacionId === id && !r.editadoManualmente)
    );
    const nextAeatPe = recalculateProductoElaboradoBalances(
      live.aeatProductoElaborado.filter(
        (r) => !(r.origenMovimientoId === id && !r.editadoManualmente)
      )
    );
    const nextMrL1Entradas = live.mrL1Entradas.filter(
      (r) => !(r.origenMovimientoId === id && !r.editadoManualmente)
    );
    const nextMrL1Salidas = live.mrL1Salidas.filter(
      (r) => !(r.origenMovimientoId === id && !r.editadoManualmente)
    );
    const nextMrL3Movimientos = live.mrL3Movimientos.filter(
      (r) => !(r.origenMovimientoId === id && !r.editadoManualmente)
    );
    const nextMrL4Practicas = live.mrL4Practicas.filter(
      (r) => !(r.origenMovimientoId === id && !r.editadoManualmente)
    );
    const nextMrL5Procesos = reindexLibro5Procesos(
      live.mrL5Procesos.filter((r) => !(r.origenMovimientoId === id && !r.editadoManualmente))
    );

    currentStateRef.current = {
      ...live,
      elaboraciones: nextElabs,
      depositos: nextDepositos,
      appccLimpieza: nextAppccLimpieza,
      appccResiduos: nextAppccResiduos,
      aeatProductoElaborado: nextAeatPe,
      mrL1Entradas: nextMrL1Entradas,
      mrL1Salidas: nextMrL1Salidas,
      mrL3Movimientos: nextMrL3Movimientos,
      mrL4Practicas: nextMrL4Practicas,
      mrL5Procesos: nextMrL5Procesos,
    };

    setElaboraciones(nextElabs);
    if (nextDepositos !== live.depositos) {
      setDepositos(nextDepositos);
      markRecordsDirty('depositos', getChangedRecordIds(live.depositos, nextDepositos));
    }
    setAppccLimpieza(nextAppccLimpieza);
    setAppccResiduos(nextAppccResiduos);
    setAeatProductoElaborado(nextAeatPe);
    setMrL1Entradas(nextMrL1Entradas);
    setMrL1Salidas(nextMrL1Salidas);
    setMrL3Movimientos(nextMrL3Movimientos);
    setMrL4Practicas(nextMrL4Practicas);
    setMrL5Procesos(nextMrL5Procesos);
    markRecordsDirty('aeat_producto_elaborado', getChangedRecordIds(live.aeatProductoElaborado, nextAeatPe));
    markRecordsDirty('mr_l5_procesos', getChangedRecordIds(live.mrL5Procesos, nextMrL5Procesos));
    return true;
  };

  // CRUD: Embotellados (Automatic bottle calculation 0.75L + Supplies deduction + Tank decrease)
  const addEmbotellado = (
    embData: Omit<EmbotelladoRegistro, 'id' | 'fechaRegistro' | 'cantidadBotellas075' | 'botellasDisponibles'>
  ): EmbotelladoRegistro => {
    const live = getLiveState();
    const newId = getNextSeqId(live.embotellados, `EMB-${new Date().getFullYear()}-`, 3);
    const botellasCalc = Math.floor(embData.cantidadLitros / 0.75);

    const newEmb: EmbotelladoRegistro = {
      ...embData,
      id: newId,
      cantidadBotellas075: botellasCalc,
      botellasDisponibles: botellasCalc,
      fechaRegistro: new Date().toISOString(),
    };

    const nextEmbotellados = [newEmb, ...live.embotellados];

    // 1. Discount liters from origin tank
    const nextDepositos = live.depositos.map((d) => {
      if (d.id === embData.depositoProcedenciaId) {
        const rest = cleanTankLiters(Math.max(0, (Number(d.litrosActuales) || 0) - embData.cantidadLitros));
        return {
          ...d,
          litrosActuales: rest,
          variedades: rest <= 0 ? [] : scaleTankVarietiesForNewLiters(d.variedades, rest),
          vinoNombre: rest <= 0 ? '' : embData.identificacionVino?.trim() || d.vinoNombre,
          estado: rest <= 0 ? ('Vacío' as const) : d.estado,
          ultimaOperacion: `Embotellado Lote ${embData.lote} (${botellasCalc} bot)`,
          fechaUltimaOperacion: embData.fecha,
        };
      }
      return d;
    });

    // 2. Automatically generate supply deductions (movimientos de insumos)
    const nowTs = Date.now();
    const newSupplyMovements: MovimientoInsumo[] = [];

    if (embData.insumos.tipoCorcho) {
      newSupplyMovements.push({
        id: `INS-OUT-${nowTs}-1`,
        fecha: embData.fecha,
        tipoInsumo: 'corchos',
        subtipo: embData.insumos.tipoCorcho,
        movimiento: 'salida',
        cantidad: botellasCalc,
        embotelladoLoteAsociado: embData.lote,
        observaciones: `Consumo automático embotellado lote ${embData.lote}`,
        fechaRegistro: new Date().toISOString(),
      });
    }

    if (embData.insumos.tipoBotella) {
      newSupplyMovements.push({
        id: `INS-OUT-${nowTs}-2`,
        fecha: embData.fecha,
        tipoInsumo: 'botellas',
        subtipo: embData.insumos.tipoBotella,
        movimiento: 'salida',
        cantidad: botellasCalc,
        embotelladoLoteAsociado: embData.lote,
        observaciones: `Consumo automático embotellado lote ${embData.lote}`,
        fechaRegistro: new Date().toISOString(),
      });
    }

    if (embData.etiquetado && embData.insumos.tipoEtiqueta) {
      newSupplyMovements.push({
        id: `INS-OUT-${nowTs}-3`,
        fecha: embData.fecha,
        tipoInsumo: 'etiquetas',
        subtipo: embData.insumos.tipoEtiqueta,
        movimiento: 'salida',
        cantidad: botellasCalc,
        embotelladoLoteAsociado: embData.lote,
        observaciones: `Etiquetas marca ${embData.insumos.tipoEtiqueta} para lote ${embData.lote}`,
        fechaRegistro: new Date().toISOString(),
      });
    }

    if (embData.insumos.cajasUtilizadas && embData.insumos.cajasUtilizadas > 0) {
      newSupplyMovements.push({
        id: `INS-OUT-${nowTs}-4`,
        fecha: embData.fecha,
        tipoInsumo: 'cajas',
        subtipo: embData.insumos.tipoCaja,
        movimiento: 'salida',
        cantidad: embData.insumos.cajasUtilizadas,
        embotelladoLoteAsociado: embData.lote,
        observaciones: `Cajas ${embData.insumos.tipoCaja} usadas en lote ${embData.lote}`,
        fechaRegistro: new Date().toISOString(),
      });
    }

    const nextInsumos =
      newSupplyMovements.length > 0
        ? [...newSupplyMovements, ...live.insumosMovimientos]
        : live.insumosMovimientos;

    // APPCC Automático
    const responsableAppcc = live.bodegaConfig.responsableTecnico || 'Héctor Pérez Formoso';
    const autoLd = buildLimpiezaForEmbotellado(newEmb, responsableAppcc);
    const nuevosLd = autoLd.filter(
      (n) =>
        !live.appccLimpieza.some(
          (e) =>
            e.fecha === n.fecha &&
            e.zonaEquipo.toUpperCase() === n.zonaEquipo.toUpperCase()
        )
    );
    const nextAppccLimpieza = [...nuevosLd, ...live.appccLimpieza];

    // AEAT Automático
    let nextAeatPe = live.aeatProductoElaborado;
    if (!live.aeatProductoElaborado.some((r) => r.origenMovimientoId === newEmb.id)) {
      const newRow = buildAeatProductoFromEmbotellado(newEmb, live.bodegaConfig);
      nextAeatPe = recalculateProductoElaboradoBalances([...live.aeatProductoElaborado, newRow]);
    }

    // Medio Rural Automático: Libro 1 (Saídas) + Libro 2 (Entradas Embotellados)
    let nextMrL1Salidas = live.mrL1Salidas;
    if (!live.mrL1Salidas.some((r) => r.origenMovimientoId === newEmb.id)) {
      nextMrL1Salidas = [
        ...live.mrL1Salidas,
        buildMedioRuralL1SalidaFromEmbotellado(newEmb),
      ].sort((a, b) => a.data.localeCompare(b.data));
    }

    let nextMrL2Entradas = live.mrL2Entradas;
    if (!live.mrL2Entradas.some((r) => r.origenEmbotelladoId === newEmb.id)) {
      nextMrL2Entradas = [
        ...live.mrL2Entradas,
        buildMedioRuralL2EntradaFromEmbotellado(newEmb),
      ].sort((a, b) => a.data.localeCompare(b.data));
    }

    currentStateRef.current = {
      ...live,
      embotellados: nextEmbotellados,
      depositos: nextDepositos,
      insumosMovimientos: nextInsumos,
      appccLimpieza: nextAppccLimpieza,
      aeatProductoElaborado: nextAeatPe,
      mrL1Salidas: nextMrL1Salidas,
      mrL2Entradas: nextMrL2Entradas,
    };

    setEmbotellados(nextEmbotellados);
    setDepositos(nextDepositos);
    if (nextInsumos !== live.insumosMovimientos) setInsumosMovimientos(nextInsumos);
    setAppccLimpieza(nextAppccLimpieza);
    setAeatProductoElaborado(nextAeatPe);
    setMrL1Salidas(nextMrL1Salidas);
    setMrL2Entradas(nextMrL2Entradas);

    markRecordsDirty('aeat_producto_elaborado', getChangedRecordIds(live.aeatProductoElaborado, nextAeatPe));
    markRecordsDirty('mr_l1_salidas', getChangedRecordIds(live.mrL1Salidas, nextMrL1Salidas));
    markRecordsDirty('mr_l2_entradas', getChangedRecordIds(live.mrL2Entradas, nextMrL2Entradas));

    return newEmb;
  };

  const updateEmbotellado = (id: string, updated: Partial<EmbotelladoRegistro>) => {
    const live = getLiveState();
    const nextEmbotellados = live.embotellados.map((emb) => {
      if (emb.id === id) {
        const newLitros = updated.cantidadLitros ?? emb.cantidadLitros;
        const newBotellas = updated.cantidadBotellas075 ?? Math.floor(newLitros / 0.75);
        const newLote = updated.lote ?? emb.lote;
        const totalSalidasParaEsteLote = live.salidas
          .filter((s) => s.lote === newLote || s.embotelladoId === emb.id)
          .reduce((sum, s) => sum + s.cantidadBotellas, 0);
        const disponible =
          updated.botellasDisponibles ?? Math.max(0, newBotellas - totalSalidasParaEsteLote);
        return {
          ...emb,
          ...updated,
          cantidadLitros: newLitros,
          cantidadBotellas075: newBotellas,
          botellasDisponibles: disponible,
        };
      }
      return emb;
    });

    const nextAeatPe = syncProductoElaboradoWithBodega(
      live.aeatProductoElaborado,
      {
        entradasUva: live.entradasUva,
        elaboraciones: live.elaboraciones,
        embotellados: nextEmbotellados,
        salidas: live.salidas,
        depositos: live.depositos,
        config: live.bodegaConfig,
      },
      { addMissing: false, updateExisting: true }
    );
    const nextMrL1Salidas = syncMedioRuralLibro1(
      live.mrL1Entradas,
      live.mrL1Salidas,
      {
        entradasUva: live.entradasUva,
        elaboraciones: live.elaboraciones,
        embotellados: nextEmbotellados,
        depositos: live.depositos,
      },
      { addMissing: false, updateExisting: true }
    ).salidas;
    const nextMrL2Entradas = syncMedioRuralLibro2(
      live.mrL2Entradas,
      live.mrL2Salidas,
      { embotellados: nextEmbotellados, salidas: live.salidas },
      { addMissing: false, updateExisting: true }
    ).entradas;

    currentStateRef.current = {
      ...live,
      embotellados: nextEmbotellados,
      aeatProductoElaborado: nextAeatPe,
      mrL1Salidas: nextMrL1Salidas,
      mrL2Entradas: nextMrL2Entradas,
    };

    setEmbotellados(nextEmbotellados);
    setAeatProductoElaborado(nextAeatPe);
    setMrL1Salidas(nextMrL1Salidas);
    setMrL2Entradas(nextMrL2Entradas);

    markRecordsDirty('aeat_producto_elaborado', getChangedRecordIds(live.aeatProductoElaborado, nextAeatPe));
    markRecordsDirty('mr_l1_salidas', getChangedRecordIds(live.mrL1Salidas, nextMrL1Salidas));
    markRecordsDirty('mr_l2_entradas', getChangedRecordIds(live.mrL2Entradas, nextMrL2Entradas));
  };

  const deleteEmbotellado = (id: string): boolean => {
    const check = checkReferentialIntegrity('embotellado', id);
    if (!check.canDelete) return false;

    const live = getLiveState();
    const emb = live.embotellados.find((e) => e.id === id);
    let nextInsumos = live.insumosMovimientos;
    let nextDepositos = live.depositos;

    if (emb) {
      nextInsumos = live.insumosMovimientos.filter((m) => m.embotelladoLoteAsociado !== emb.lote);
      if (emb.depositoProcedenciaId) {
        const remainingEmbs = live.embotellados.filter((e) => e.id !== id);
        nextDepositos = live.depositos.map((d) => {
          if (d.id === emb.depositoProcedenciaId) {
            const cap = Number(d.capacidadLitros) || 0;
            const restored = (Number(d.litrosActuales) || 0) + emb.cantidadLitros;
            const newLitros = cap > 0 ? Math.min(cap, restored) : restored;
            const latest = recomputeTankLatestOp(
              d.id,
              live.entradasUva,
              live.elaboraciones,
              remainingEmbs,
              newLitros
            );
            return {
              ...d,
              litrosActuales: newLitros,
              estado: d.estado === 'Vacío' && newLitros > 0 ? ('Listo para embotellar' as const) : d.estado,
              vinoNombre: d.vinoNombre?.trim() || emb.identificacionVino?.trim() || '',
              ultimaOperacion: latest.ultimaOperacion,
              fechaUltimaOperacion: latest.fechaUltimaOperacion,
            };
          }
          return d;
        });
      }
    }

    const nextEmbotellados = live.embotellados.filter((e) => e.id !== id);
    const nextAeatPe = recalculateProductoElaboradoBalances(
      live.aeatProductoElaborado.filter(
        (r) => !(r.origenMovimientoId === id && !r.editadoManualmente)
      )
    );
    const nextMrL1Salidas = live.mrL1Salidas.filter(
      (r) => !(r.origenMovimientoId === id && !r.editadoManualmente)
    );
    const nextMrL2Entradas = live.mrL2Entradas.filter(
      (r) => !(r.origenEmbotelladoId === id && !r.editadoManualmente)
    );

    currentStateRef.current = {
      ...live,
      insumosMovimientos: nextInsumos,
      depositos: nextDepositos,
      embotellados: nextEmbotellados,
      aeatProductoElaborado: nextAeatPe,
      mrL1Salidas: nextMrL1Salidas,
      mrL2Entradas: nextMrL2Entradas,
    };

    if (nextInsumos !== live.insumosMovimientos) setInsumosMovimientos(nextInsumos);
    if (nextDepositos !== live.depositos) setDepositos(nextDepositos);
    setEmbotellados(nextEmbotellados);
    setAeatProductoElaborado(nextAeatPe);
    setMrL1Salidas(nextMrL1Salidas);
    setMrL2Entradas(nextMrL2Entradas);
    return true;
  };

  // CRUD: Salidas
  const addSalida = (salidaData: Omit<SalidaRegistro, 'id' | 'fechaRegistro'>): SalidaRegistro => {
    const live = getLiveState();
    const newId = getNextSeqId(live.salidas, `SAL-${new Date().getFullYear()}-`, 3);
    const newSalida: SalidaRegistro = {
      ...salidaData,
      id: newId,
      fechaRegistro: new Date().toISOString(),
    };

    const nextSalidas = [newSalida, ...live.salidas];

    // Update available bottles on embotellados immediately using fresh nextSalidas
    const nextEmbotellados = live.embotellados.map((emb) => {
      const totalSalidasParaEsteLote = nextSalidas
        .filter((s) => s.lote === emb.lote || s.embotelladoId === emb.id)
        .reduce((sum, s) => sum + s.cantidadBotellas, 0);
      const disponible = Math.max(0, emb.cantidadBotellas075 - totalSalidasParaEsteLote);
      return emb.botellasDisponibles === disponible
        ? emb
        : { ...emb, botellasDisponibles: disponible };
    });

    // Trigger AEAT Automático using fresh embotellados
    let nextAeatPe = live.aeatProductoElaborado;
    if (!live.aeatProductoElaborado.some((r) => r.origenMovimientoId === newSalida.id)) {
      const newRow = buildAeatProductoFromSalida(newSalida, nextEmbotellados);
      nextAeatPe = recalculateProductoElaboradoBalances([...live.aeatProductoElaborado, newRow]);
    }

    // Trigger Medio Rural Automático: Libro 2 Saídas Embotellados
    let nextMrL2Salidas = live.mrL2Salidas;
    if (!live.mrL2Salidas.some((r) => r.origenSalidaId === newSalida.id)) {
      nextMrL2Salidas = [...live.mrL2Salidas, buildMedioRuralL2SalidaFromSalida(newSalida)].sort(
        (a, b) => a.data.localeCompare(b.data)
      );
    }

    currentStateRef.current = {
      ...live,
      salidas: nextSalidas,
      embotellados: nextEmbotellados,
      aeatProductoElaborado: nextAeatPe,
      mrL2Salidas: nextMrL2Salidas,
    };

    setSalidas(nextSalidas);
    setEmbotellados(nextEmbotellados);
    setAeatProductoElaborado(nextAeatPe);
    setMrL2Salidas(nextMrL2Salidas);

    markRecordsDirty('aeat_producto_elaborado', getChangedRecordIds(live.aeatProductoElaborado, nextAeatPe));
    markRecordsDirty('mr_l2_salidas', getChangedRecordIds(live.mrL2Salidas, nextMrL2Salidas));

    return newSalida;
  };

  const updateSalida = (id: string, updated: Partial<SalidaRegistro>) => {
    const live = getLiveState();
    const nextSalidas = live.salidas.map((s) => (s.id === id ? { ...s, ...updated } : s));
    const nextEmbotellados = live.embotellados.map((emb) => {
      const totalSalidasParaEsteLote = nextSalidas
        .filter((s) => s.lote === emb.lote || s.embotelladoId === emb.id)
        .reduce((sum, s) => sum + s.cantidadBotellas, 0);
      const disponible = Math.max(0, emb.cantidadBotellas075 - totalSalidasParaEsteLote);
      return emb.botellasDisponibles === disponible
        ? emb
        : { ...emb, botellasDisponibles: disponible };
    });

    const nextAeatPe = syncProductoElaboradoWithBodega(
      live.aeatProductoElaborado,
      {
        entradasUva: live.entradasUva,
        elaboraciones: live.elaboraciones,
        embotellados: nextEmbotellados,
        salidas: nextSalidas,
        depositos: live.depositos,
        config: live.bodegaConfig,
      },
      { addMissing: false, updateExisting: true }
    );
    const nextMrL2Salidas = syncMedioRuralLibro2(
      live.mrL2Entradas,
      live.mrL2Salidas,
      { embotellados: nextEmbotellados, salidas: nextSalidas },
      { addMissing: false, updateExisting: true }
    ).salidas;

    currentStateRef.current = {
      ...live,
      salidas: nextSalidas,
      embotellados: nextEmbotellados,
      aeatProductoElaborado: nextAeatPe,
      mrL2Salidas: nextMrL2Salidas,
    };

    setSalidas(nextSalidas);
    setEmbotellados(nextEmbotellados);
    setAeatProductoElaborado(nextAeatPe);
    setMrL2Salidas(nextMrL2Salidas);

    markRecordsDirty('aeat_producto_elaborado', getChangedRecordIds(live.aeatProductoElaborado, nextAeatPe));
    markRecordsDirty('mr_l2_salidas', getChangedRecordIds(live.mrL2Salidas, nextMrL2Salidas));
  };

  const deleteSalida = (id: string): boolean => {
    const live = getLiveState();
    const nextSalidas = live.salidas.filter((s) => s.id !== id);
    const nextAeatPe = recalculateProductoElaboradoBalances(
      live.aeatProductoElaborado.filter(
        (r) => !(r.origenMovimientoId === id && !r.editadoManualmente)
      )
    );
    const nextMrL2Salidas = live.mrL2Salidas.filter(
      (r) => !(r.origenSalidaId === id && !r.editadoManualmente)
    );

    currentStateRef.current = {
      ...live,
      salidas: nextSalidas,
      aeatProductoElaborado: nextAeatPe,
      mrL2Salidas: nextMrL2Salidas,
    };

    setSalidas(nextSalidas);
    setAeatProductoElaborado(nextAeatPe);
    setMrL2Salidas(nextMrL2Salidas);
    return true;
  };

  // CRUD: Insumos
  const addMovimientoInsumo = (
    movData: Omit<MovimientoInsumo, 'id' | 'fechaRegistro'>
  ): MovimientoInsumo => {
    const newId = `INS-${Date.now()}`;
    const newMov: MovimientoInsumo = {
      ...movData,
      id: newId,
      fechaRegistro: new Date().toISOString(),
    };

    setInsumosMovimientos((prev) => [newMov, ...prev]);

    // Sincronizar proveedor en Plan Control Proveedores APPCC si aún no existe
    if (movData.proveedor && movData.proveedor.trim()) {
      setAppccProveedores((prev) => {
        const nuevos = extractSuppliersFromInsumos([newMov], prev);
        return nuevos.length > 0 ? [...nuevos, ...prev] : prev;
      });
    }

    return newMov;
  };

  const updateMovimientoInsumo = (id: string, updated: Partial<MovimientoInsumo>) => {
    setInsumosMovimientos((prev) => prev.map((m) => (m.id === id ? { ...m, ...updated } : m)));
  };

  const deleteMovimientoInsumo = (id: string): boolean => {
    setInsumosMovimientos((prev) => prev.filter((m) => m.id !== id));
    return true;
  };

  // CRUD: Analíticas internas (no aparecen en trazabilidad ni libros oficiales)
  const addAnalitica = (
    data: Omit<AnaliticaRegistro, 'id' | 'fechaRegistro'>
  ): AnaliticaRegistro => {
    const newItem: AnaliticaRegistro = {
      ...data,
      id: `ANA-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      fechaRegistro: new Date().toISOString(),
    };
    setAnaliticas((prev) => [newItem, ...prev]);
    return newItem;
  };

  const addAnaliticasBatch = (
    items: Array<Omit<AnaliticaRegistro, 'id' | 'fechaRegistro'>>
  ): AnaliticaRegistro[] => {
    const now = Date.now();
    const created: AnaliticaRegistro[] = items.map((item, idx) => ({
      ...item,
      id: `ANA-${now}-${idx}`,
      fechaRegistro: new Date().toISOString(),
    }));
    setAnaliticas((prev) => [...created, ...prev]);
    return created;
  };

  const updateAnalitica = (id: string, updated: Partial<AnaliticaRegistro>) => {
    setAnaliticas((prev) => prev.map((a) => (a.id === id ? { ...a, ...updated } : a)));
  };

  const deleteAnalitica = (id: string): boolean => {
    setAnaliticas((prev) => prev.filter((a) => a.id !== id));
    return true;
  };

  // CRUD: APPCC Sanidad
  const addAppccAgua = (item: Omit<AppccAguaRegistro, 'id' | 'fechaRegistro'>): AppccAguaRegistro => {
    const created: AppccAguaRegistro = {
      ...item,
      origenAutomatico: item.origenAutomatico || 'Manual',
      id: `APPCC-AG-${Date.now()}`,
      fechaRegistro: new Date().toISOString(),
    };
    setAppccAgua((prev) => [created, ...prev]);
    return created;
  };

  const updateAppccAgua = (id: string, updated: Partial<AppccAguaRegistro>) => {
    setAppccAgua((prev) =>
      prev.map((x) => (x.id === id ? { ...x, ...updated, editadoManualmente: true } : x))
    );
  };

  const deleteAppccAgua = (id: string): boolean => {
    setAppccAgua((prev) => prev.filter((x) => x.id !== id));
    return true;
  };

  const addAppccLimpieza = (item: Omit<AppccLimpiezaRegistro, 'id' | 'fechaRegistro'>): AppccLimpiezaRegistro => {
    const created: AppccLimpiezaRegistro = {
      ...item,
      categoria: item.categoria || getCategoriaZonaLd(item.zonaEquipo),
      origenAutomatico: item.origenAutomatico || 'Manual',
      id: `APPCC-LD-${Date.now()}`,
      fechaRegistro: new Date().toISOString(),
    };
    setAppccLimpieza((prev) => [created, ...prev]);
    return created;
  };

  const updateAppccLimpieza = (id: string, updated: Partial<AppccLimpiezaRegistro>) => {
    setAppccLimpieza((prev) =>
      prev.map((x) => (x.id === id ? { ...x, ...updated, editadoManualmente: true } : x))
    );
  };

  const toggleAppccLimpiezaCelda = (fecha: string, zonaEquipo: string) => {
    const zonaUpper = zonaEquipo.toUpperCase();
    const existente = appccLimpieza.find(
      (l) => l.fecha === fecha && l.zonaEquipo.toUpperCase() === zonaUpper
    );
    if (!existente) {
      const created: AppccLimpiezaRegistro = {
        id: `APPCC-LD-CELL-${Date.now()}-${zonaUpper}`,
        fecha,
        categoria: getCategoriaZonaLd(zonaUpper),
        zonaEquipo: zonaUpper,
        productoUsado:
          getCategoriaZonaLd(zonaUpper) === 'DEPOSITOS'
            ? 'Sosa cáustica diluida + aclarado abundante'
            : getCategoriaZonaLd(zonaUpper) === 'MAQUINARIA'
            ? 'Agua potable a presión / solución alimentaria'
            : 'Detergente / desinfectante alimentario',
        conforme: true,
        responsable: bodegaConfig.responsableTecnico || 'Héctor Pérez Formoso',
        origenAutomatico: 'Manual',
        editadoManualmente: true,
        observaciones: 'Marcado manualmente desde matriz L+D.',
        fechaRegistro: new Date().toISOString(),
      };
      setAppccLimpieza((prev) => [created, ...prev]);
    } else if (existente.conforme) {
      setAppccLimpieza((prev) =>
        prev.map((x) =>
          x.id === existente.id
            ? {
                ...x,
                conforme: false,
                editadoManualmente: true,
                observaciones: x.observaciones
                  ? `${x.observaciones} (Marcado incidencia manual)`
                  : 'Marcado incidencia manual en matriz L+D',
              }
            : x
        )
      );
    } else {
      setAppccLimpieza((prev) => prev.filter((x) => x.id !== existente.id));
    }
  };

  const deleteAppccLimpieza = (id: string): boolean => {
    setAppccLimpieza((prev) => prev.filter((x) => x.id !== id));
    return true;
  };

  const addAppccResiduo = (item: Omit<AppccResiduoRegistro, 'id' | 'fechaRegistro'>): AppccResiduoRegistro => {
    const created: AppccResiduoRegistro = {
      ...item,
      conforme: item.conforme ?? true,
      origenAutomatico: item.origenAutomatico || 'Manual',
      id: `APPCC-RES-${Date.now()}`,
      fechaRegistro: new Date().toISOString(),
    };
    setAppccResiduos((prev) => [created, ...prev]);
    return created;
  };

  const updateAppccResiduo = (id: string, updated: Partial<AppccResiduoRegistro>) => {
    setAppccResiduos((prev) =>
      prev.map((x) => (x.id === id ? { ...x, ...updated, editadoManualmente: true } : x))
    );
  };

  const deleteAppccResiduo = (id: string): boolean => {
    setAppccResiduos((prev) => prev.filter((x) => x.id !== id));
    return true;
  };

  const addAppccPlagaMant = (
    item: Omit<AppccPlagaMantenimientoRegistro, 'id' | 'fechaRegistro'>
  ): AppccPlagaMantenimientoRegistro => {
    const created: AppccPlagaMantenimientoRegistro = {
      ...item,
      origenAutomatico: item.origenAutomatico || 'Manual',
      id: `APPCC-PM-${Date.now()}`,
      fechaRegistro: new Date().toISOString(),
    };
    setAppccPlagasMant((prev) => [created, ...prev]);
    return created;
  };

  const updateAppccPlagaMant = (
    id: string,
    updated: Partial<AppccPlagaMantenimientoRegistro>
  ) => {
    setAppccPlagasMant((prev) =>
      prev.map((x) => (x.id === id ? { ...x, ...updated, editadoManualmente: true } : x))
    );
  };

  const deleteAppccPlagaMant = (id: string): boolean => {
    setAppccPlagasMant((prev) => prev.filter((x) => x.id !== id));
    return true;
  };

  const addAppccProveedor = (
    item: Omit<AppccProveedorRegistro, 'id' | 'fechaRegistro'>
  ): AppccProveedorRegistro => {
    const created: AppccProveedorRegistro = {
      ...item,
      origenAutomatico: item.origenAutomatico || 'Manual',
      id: `APPCC-PROV-${Date.now()}`,
      fechaRegistro: new Date().toISOString(),
    };
    setAppccProveedores((prev) => [created, ...prev]);
    return created;
  };

  const updateAppccProveedor = (id: string, updated: Partial<AppccProveedorRegistro>) => {
    setAppccProveedores((prev) =>
      prev.map((x) => (x.id === id ? { ...x, ...updated, editadoManualmente: true } : x))
    );
  };

  const deleteAppccProveedor = (id: string): boolean => {
    setAppccProveedores((prev) => prev.filter((x) => x.id !== id));
    return true;
  };

  const addAppccIncidencia = (
    item: Omit<AppccIncidenciaRegistro, 'id' | 'fechaRegistro'>
  ): AppccIncidenciaRegistro => {
    const created: AppccIncidenciaRegistro = {
      ...item,
      id: `APPCC-INC-${Date.now()}`,
      fechaRegistro: new Date().toISOString(),
    };
    setAppccIncidencias((prev) => [created, ...prev]);
    return created;
  };

  const updateAppccIncidencia = (id: string, updated: Partial<AppccIncidenciaRegistro>) => {
    setAppccIncidencias((prev) => prev.map((x) => (x.id === id ? { ...x, ...updated } : x)));
  };

  const deleteAppccIncidencia = (id: string): boolean => {
    setAppccIncidencias((prev) => prev.filter((x) => x.id !== id));
    return true;
  };

  const generarRegistrosMesAppcc = (yearMonth: string, onlyUpToToday = false): number => {
    const [yearStr, monthStr] = yearMonth.split('-');
    const year = Number(yearStr);
    const month = Number(monthStr);
    if (!year || !month) return 0;

    const responsableAppcc = bodegaConfig.responsableTecnico || 'Héctor Pérez Formoso';
    let addedTotal = 0;

    // 1. Sync unlogged operational records from entradasUva, elaboraciones, embotellados
    const opLdCandidates: AppccLimpiezaRegistro[] = [];
    entradasUva.forEach((ent) => {
      if (ent.fecha.startsWith(yearMonth)) {
        opLdCandidates.push(...buildLimpiezaForEntradaUva(ent, responsableAppcc));
      }
    });
    elaboraciones.forEach((el) => {
      if (el.fecha.startsWith(yearMonth)) {
        opLdCandidates.push(...buildLimpiezaForElaboracion(el, responsableAppcc));
      }
    });
    embotellados.forEach((emb) => {
      if (emb.fecha.startsWith(yearMonth)) {
        opLdCandidates.push(...buildLimpiezaForEmbotellado(emb, responsableAppcc));
      }
    });

    // 2. Scheduled frequencies (Agua mensual RD 3/2023 + backfill hasta hoy, L+D semanal/mensual, DDD mensual, Mantenimiento anual)
    const { newAgua, newLimpieza, newPlagasMant } = generateScheduledAppccForMonth({
      year,
      month,
      existingAgua: appccAgua,
      existingLimpieza: [...opLdCandidates, ...appccLimpieza],
      existingPlagasMant: appccPlagasMant,
      responsable: responsableAppcc,
      onlyUpToToday,
    });

    const backfillAgua = generateBackfillAguaUntilToday({
      existingAgua: [...newAgua, ...appccAgua],
      startYearMonth: '2024-09',
      responsable: responsableAppcc,
    });
    const totalNewAgua = [...newAgua, ...backfillAgua];

    const missingOpLd = opLdCandidates.filter(
      (cand) =>
        !appccLimpieza.some(
          (ex) =>
            ex.fecha === cand.fecha &&
            ex.zonaEquipo.toUpperCase() === cand.zonaEquipo.toUpperCase()
        )
    );

    // Deduplicate combined missing L+D
    const combinedNewLd: AppccLimpiezaRegistro[] = [];
    [...missingOpLd, ...newLimpieza].forEach((item) => {
      const dup =
        appccLimpieza.some(
          (ex) =>
            ex.fecha === item.fecha &&
            ex.zonaEquipo.toUpperCase() === item.zonaEquipo.toUpperCase()
        ) ||
        combinedNewLd.some(
          (ex) =>
            ex.fecha === item.fecha &&
            ex.zonaEquipo.toUpperCase() === item.zonaEquipo.toUpperCase()
        );
      if (!dup) combinedNewLd.push(item);
    });

    if (totalNewAgua.length > 0) {
      setAppccAgua((prev) =>
        [...totalNewAgua, ...prev].sort((a, b) => b.fecha.localeCompare(a.fecha))
      );
      addedTotal += totalNewAgua.length;
    }
    if (combinedNewLd.length > 0) {
      setAppccLimpieza((prev) => [...combinedNewLd, ...prev]);
      addedTotal += combinedNewLd.length;
    }
    if (newPlagasMant.length > 0) {
      setAppccPlagasMant((prev) => [...newPlagasMant, ...prev]);
      addedTotal += newPlagasMant.length;
    }

    // 3. Ensure suppliers from insumos are present
    const missingProv = extractSuppliersFromInsumos(insumosMovimientos, appccProveedores);
    if (missingProv.length > 0) {
      setAppccProveedores((prev) => [...missingProv, ...prev]);
      addedTotal += missingProv.length;
    }

    return addedTotal;
  };

  // CRUD: Libros Agencia Tributaria (II.EE.)
  const updateAeatSumaAnterior = (suma: AeatMateriaPrimaSumaAnterior) => {
    setAeatSumaAnterior(suma);
  };

  const addAeatMateriaPrima = (
    item: Omit<AeatMateriaPrimaRegistro, 'id' | 'fechaRegistro'>
  ): AeatMateriaPrimaRegistro => {
    const created: AeatMateriaPrimaRegistro = {
      ...item,
      origenAutomatico: item.origenAutomatico || 'Manual',
      id: `AEAT-MP-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      fechaRegistro: new Date().toISOString(),
    };
    setAeatMateriasPrimas((prev) =>
      [...prev, created].sort((a, b) => a.numeroOrden - b.numeroOrden)
    );
    return created;
  };

  const updateAeatMateriaPrima = (
    id: string,
    updated: Partial<AeatMateriaPrimaRegistro>
  ) => {
    setAeatMateriasPrimas((prev) =>
      prev
        .map((r) => (r.id === id ? { ...r, ...updated, editadoManualmente: true } : r))
        .sort((a, b) => a.numeroOrden - b.numeroOrden)
    );
  };

  const deleteAeatMateriaPrima = (id: string): boolean => {
    setAeatMateriasPrimas((prev) => prev.filter((r) => r.id !== id));
    return true;
  };

  const syncAeatMateriasPrimasFromVendimia = (): number => {
    const live = getLiveState();
    const next = syncMateriasPrimasWithEntradas(
      live.aeatMateriasPrimas,
      live.entradasUva,
      live.bodegaConfig,
      {
        addMissing: true,
        updateExisting: true,
      }
    );
    const addedCount = Math.max(0, next.length - live.aeatMateriasPrimas.length);
    const changedIds = getChangedRecordIds(live.aeatMateriasPrimas, next);
    currentStateRef.current = { ...live, aeatMateriasPrimas: next };
    setAeatMateriasPrimas(next);
    markRecordsDirty('aeat_materias_primas', changedIds);
    return addedCount;
  };

  const addAeatProductoElaborado = (
    item: Omit<AeatProductoElaboradoRegistro, 'id' | 'fechaRegistro'>
  ): AeatProductoElaboradoRegistro => {
    const created: AeatProductoElaboradoRegistro = {
      ...item,
      origenTipo: item.origenTipo || 'manual',
      editadoManualmente: item.editadoManualmente ?? true,
      id: `AEAT-PE-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      fechaRegistro: new Date().toISOString(),
    };
    setAeatProductoElaborado((prev) =>
      recalculateProductoElaboradoBalances([...prev, created])
    );
    return created;
  };

  const updateAeatProductoElaborado = (
    id: string,
    updated: Partial<AeatProductoElaboradoRegistro>
  ) => {
    setAeatProductoElaborado((prev) =>
      recalculateProductoElaboradoBalances(
        prev.map((r) => (r.id === id ? { ...r, ...updated, editadoManualmente: true } : r))
      )
    );
  };

  const deleteAeatProductoElaborado = (id: string): boolean => {
    setAeatProductoElaborado((prev) =>
      recalculateProductoElaboradoBalances(prev.filter((r) => r.id !== id))
    );
    return true;
  };

  const syncAeatProductoElaboradoFromBodega = (): number => {
    const live = getLiveState();
    const next = syncProductoElaboradoWithBodega(
      live.aeatProductoElaborado,
      {
        entradasUva: live.entradasUva,
        elaboraciones: live.elaboraciones,
        embotellados: live.embotellados,
        salidas: live.salidas,
        depositos: live.depositos,
        config: live.bodegaConfig,
      },
      { addMissing: true, updateExisting: true }
    );
    const addedCount = Math.max(0, next.length - live.aeatProductoElaborado.length);
    const changedIds = getChangedRecordIds(live.aeatProductoElaborado, next);
    currentStateRef.current = { ...live, aeatProductoElaborado: next };
    setAeatProductoElaborado(next);
    markRecordsDirty('aeat_producto_elaborado', changedIds);
    return addedCount;
  };

  // CRUD: Libros Medio Rural (Xunta de Galicia)
  const updateMrL1SumaEntradas = (suma: MedioRuralEntradaSalidaSuma) => {
    setMrL1SumaEntradas(suma);
  };

  const updateMrL1SumaSalidas = (suma: MedioRuralEntradaSalidaSuma) => {
    setMrL1SumaSalidas(suma);
  };

  const addMrL1Entrada = (
    item: Omit<MedioRuralEntradaRegistro, 'id' | 'fechaRegistro'>
  ): MedioRuralEntradaRegistro => {
    const created: MedioRuralEntradaRegistro = {
      ...item,
      origenAutomatico: item.origenAutomatico || 'Manual',
      editadoManualmente: item.editadoManualmente ?? true,
      id: `MR-L1-ENT-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      fechaRegistro: new Date().toISOString(),
    };
    setMrL1Entradas((prev) => [...prev, created].sort((a, b) => a.data.localeCompare(b.data)));
    return created;
  };

  const updateMrL1Entrada = (id: string, updated: Partial<MedioRuralEntradaRegistro>) => {
    setMrL1Entradas((prev) =>
      prev
        .map((r) => (r.id === id ? { ...r, ...updated, editadoManualmente: true } : r))
        .sort((a, b) => a.data.localeCompare(b.data))
    );
  };

  const deleteMrL1Entrada = (id: string): boolean => {
    setMrL1Entradas((prev) => prev.filter((r) => r.id !== id));
    return true;
  };

  const addMrL1Salida = (
    item: Omit<MedioRuralSalidaRegistro, 'id' | 'fechaRegistro'>
  ): MedioRuralSalidaRegistro => {
    const created: MedioRuralSalidaRegistro = {
      ...item,
      origenAutomatico: item.origenAutomatico || 'Manual',
      editadoManualmente: item.editadoManualmente ?? true,
      id: `MR-L1-SAL-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      fechaRegistro: new Date().toISOString(),
    };
    setMrL1Salidas((prev) => [...prev, created].sort((a, b) => a.data.localeCompare(b.data)));
    return created;
  };

  const updateMrL1Salida = (id: string, updated: Partial<MedioRuralSalidaRegistro>) => {
    setMrL1Salidas((prev) =>
      prev
        .map((r) => (r.id === id ? { ...r, ...updated, editadoManualmente: true } : r))
        .sort((a, b) => a.data.localeCompare(b.data))
    );
  };

  const deleteMrL1Salida = (id: string): boolean => {
    setMrL1Salidas((prev) => prev.filter((r) => r.id !== id));
    return true;
  };

  const updateMrL2SumaAnterior = (suma: MedioRuralEmbotelladoSumaAnterior) => {
    setMrL2SumaAnterior(suma);
  };

  const addMrL2Entrada = (
    item: Omit<MedioRuralEmbotelladoEntradaRegistro, 'id' | 'fechaRegistro'>
  ): MedioRuralEmbotelladoEntradaRegistro => {
    const created: MedioRuralEmbotelladoEntradaRegistro = {
      ...item,
      origenAutomatico: item.origenAutomatico || 'Manual',
      editadoManualmente: item.editadoManualmente ?? true,
      id: `MR-L2-ENT-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      fechaRegistro: new Date().toISOString(),
    };
    setMrL2Entradas((prev) => [...prev, created].sort((a, b) => a.data.localeCompare(b.data)));
    return created;
  };

  const updateMrL2Entrada = (
    id: string,
    updated: Partial<MedioRuralEmbotelladoEntradaRegistro>
  ) => {
    setMrL2Entradas((prev) =>
      prev
        .map((r) => (r.id === id ? { ...r, ...updated, editadoManualmente: true } : r))
        .sort((a, b) => a.data.localeCompare(b.data))
    );
  };

  const deleteMrL2Entrada = (id: string): boolean => {
    setMrL2Entradas((prev) => prev.filter((r) => r.id !== id));
    return true;
  };

  const addMrL2Salida = (
    item: Omit<MedioRuralEmbotelladoSalidaRegistro, 'id' | 'fechaRegistro'>
  ): MedioRuralEmbotelladoSalidaRegistro => {
    const created: MedioRuralEmbotelladoSalidaRegistro = {
      ...item,
      origenAutomatico: item.origenAutomatico || 'Manual',
      editadoManualmente: item.editadoManualmente ?? true,
      id: `MR-L2-SAL-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      fechaRegistro: new Date().toISOString(),
    };
    setMrL2Salidas((prev) => [...prev, created].sort((a, b) => a.data.localeCompare(b.data)));
    return created;
  };

  const updateMrL2Salida = (
    id: string,
    updated: Partial<MedioRuralEmbotelladoSalidaRegistro>
  ) => {
    setMrL2Salidas((prev) =>
      prev
        .map((r) => (r.id === id ? { ...r, ...updated, editadoManualmente: true } : r))
        .sort((a, b) => a.data.localeCompare(b.data))
    );
  };

  const deleteMrL2Salida = (id: string): boolean => {
    setMrL2Salidas((prev) => prev.filter((r) => r.id !== id));
    return true;
  };

  const updateMrL3SumaAnterior = (suma: MedioRuralMovProductoSumaAnterior) => {
    setMrL3SumaAnterior(suma);
  };

  const addMrL3Movimiento = (
    item: Omit<MedioRuralMovimientoProductoRegistro, 'id' | 'fechaRegistro'>
  ): MedioRuralMovimientoProductoRegistro => {
    const created: MedioRuralMovimientoProductoRegistro = {
      ...item,
      origenAutomatico: item.origenAutomatico || 'Manual',
      editadoManualmente: item.editadoManualmente ?? true,
      id: `MR-L3-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      fechaRegistro: new Date().toISOString(),
    };
    setMrL3Movimientos((prev) => [...prev, created].sort((a, b) => a.data.localeCompare(b.data)));
    return created;
  };

  const updateMrL3Movimiento = (
    id: string,
    updated: Partial<MedioRuralMovimientoProductoRegistro>
  ) => {
    setMrL3Movimientos((prev) =>
      prev
        .map((r) => (r.id === id ? { ...r, ...updated, editadoManualmente: true } : r))
        .sort((a, b) => a.data.localeCompare(b.data))
    );
  };

  const deleteMrL3Movimiento = (id: string): boolean => {
    setMrL3Movimientos((prev) => prev.filter((r) => r.id !== id));
    return true;
  };

  const addMrL4Practica = (
    item: Omit<MedioRuralPracticaEnologicaRegistro, 'id' | 'fechaRegistro'>
  ): MedioRuralPracticaEnologicaRegistro => {
    const created: MedioRuralPracticaEnologicaRegistro = {
      ...item,
      origenAutomatico: item.origenAutomatico || 'Manual',
      editadoManualmente: item.editadoManualmente ?? true,
      id: `MR-L4-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      fechaRegistro: new Date().toISOString(),
    };
    setMrL4Practicas((prev) => [...prev, created].sort((a, b) => a.data.localeCompare(b.data)));
    return created;
  };

  const updateMrL4Practica = (
    id: string,
    updated: Partial<MedioRuralPracticaEnologicaRegistro>
  ) => {
    setMrL4Practicas((prev) =>
      prev
        .map((r) => (r.id === id ? { ...r, ...updated, editadoManualmente: true } : r))
        .sort((a, b) => a.data.localeCompare(b.data))
    );
  };

  const deleteMrL4Practica = (id: string): boolean => {
    setMrL4Practicas((prev) => prev.filter((r) => r.id !== id));
    return true;
  };

  const addMrL5Proceso = (
    item: Omit<MedioRuralProcesoElaboracionRegistro, 'id' | 'fechaRegistro'>
  ): MedioRuralProcesoElaboracionRegistro => {
    const created: MedioRuralProcesoElaboracionRegistro = {
      ...item,
      origenAutomatico: item.origenAutomatico || 'Manual',
      editadoManualmente: item.editadoManualmente ?? true,
      id: `MR-L5-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      fechaRegistro: new Date().toISOString(),
    };
    setMrL5Procesos((prev) => reindexLibro5Procesos([...prev, created]));
    return created;
  };

  const updateMrL5Proceso = (
    id: string,
    updated: Partial<MedioRuralProcesoElaboracionRegistro>
  ) => {
    setMrL5Procesos((prev) =>
      reindexLibro5Procesos(
        prev.map((r) => (r.id === id ? { ...r, ...updated, editadoManualmente: true } : r))
      )
    );
  };

  const deleteMrL5Proceso = (id: string): boolean => {
    setMrL5Procesos((prev) => reindexLibro5Procesos(prev.filter((r) => r.id !== id)));
    return true;
  };

  const syncMedioRuralLibro = (libro: 1 | 2 | 3 | 4 | 5): number => {
    const live = getLiveState();
    if (libro === 1) {
      const next = syncMedioRuralLibro1(
        live.mrL1Entradas,
        live.mrL1Salidas,
        {
          entradasUva: live.entradasUva,
          elaboraciones: live.elaboraciones,
          embotellados: live.embotellados,
          depositos: live.depositos,
        },
        { addMissing: true, updateExisting: true }
      );
      const added =
        Math.max(0, next.entradas.length - live.mrL1Entradas.length) +
        Math.max(0, next.salidas.length - live.mrL1Salidas.length);
      const changedEnt = getChangedRecordIds(live.mrL1Entradas, next.entradas);
      const changedSal = getChangedRecordIds(live.mrL1Salidas, next.salidas);
      currentStateRef.current = {
        ...live,
        mrL1Entradas: next.entradas,
        mrL1Salidas: next.salidas,
      };
      setMrL1Entradas(next.entradas);
      setMrL1Salidas(next.salidas);
      markRecordsDirty('mr_l1_entradas', changedEnt);
      markRecordsDirty('mr_l1_salidas', changedSal);
      return added;
    }
    if (libro === 2) {
      const next = syncMedioRuralLibro2(
        live.mrL2Entradas,
        live.mrL2Salidas,
        { embotellados: live.embotellados, salidas: live.salidas },
        { addMissing: true, updateExisting: true }
      );
      const added =
        Math.max(0, next.entradas.length - live.mrL2Entradas.length) +
        Math.max(0, next.salidas.length - live.mrL2Salidas.length);
      const changedEnt = getChangedRecordIds(live.mrL2Entradas, next.entradas);
      const changedSal = getChangedRecordIds(live.mrL2Salidas, next.salidas);
      currentStateRef.current = {
        ...live,
        mrL2Entradas: next.entradas,
        mrL2Salidas: next.salidas,
      };
      setMrL2Entradas(next.entradas);
      setMrL2Salidas(next.salidas);
      markRecordsDirty('mr_l2_entradas', changedEnt);
      markRecordsDirty('mr_l2_salidas', changedSal);
      return added;
    }
    if (libro === 3) {
      const next = syncMedioRuralLibro3(
        live.mrL3Movimientos,
        { elaboraciones: live.elaboraciones, config: live.bodegaConfig },
        { addMissing: true, updateExisting: true }
      );
      const added = Math.max(0, next.length - live.mrL3Movimientos.length);
      const changed = getChangedRecordIds(live.mrL3Movimientos, next);
      currentStateRef.current = { ...live, mrL3Movimientos: next };
      setMrL3Movimientos(next);
      markRecordsDirty('mr_l3_movimientos', changed);
      return added;
    }
    if (libro === 4) {
      const next = syncMedioRuralLibro4(
        live.mrL4Practicas,
        { elaboraciones: live.elaboraciones, depositos: live.depositos },
        { addMissing: true, updateExisting: true }
      );
      const added = Math.max(0, next.length - live.mrL4Practicas.length);
      const changed = getChangedRecordIds(live.mrL4Practicas, next);
      currentStateRef.current = { ...live, mrL4Practicas: next };
      setMrL4Practicas(next);
      markRecordsDirty('mr_l4_practicas', changed);
      return added;
    }
    const next = syncMedioRuralLibro5(
      live.mrL5Procesos,
      {
        entradasUva: live.entradasUva,
        elaboraciones: live.elaboraciones,
        depositos: live.depositos,
      },
      { addMissing: true, updateExisting: true }
    );
    const added = Math.max(0, next.length - live.mrL5Procesos.length);
    const changed = getChangedRecordIds(live.mrL5Procesos, next);
    currentStateRef.current = { ...live, mrL5Procesos: next };
    setMrL5Procesos(next);
    markRecordsDirty('mr_l5_procesos', changed);
    return added;
  };

  // ---------------- DECLARACIONES FOGGA (MR441B) E INFOVI (AICA) ----------------
  const upsertFoggaDeclaracion = (dec: FoggaMr441bDeclaracion): FoggaMr441bDeclaracion => {
    const live = getLiveState();
    const idx = live.foggaDeclaraciones.findIndex((item) => item.id === dec.id);
    const nextFogga =
      idx >= 0
        ? live.foggaDeclaraciones.map((item, i) => (i === idx ? dec : item))
        : [dec, ...live.foggaDeclaraciones].sort((a, b) => b.campanaInicio - a.campanaInicio);
    currentStateRef.current = { ...live, foggaDeclaraciones: nextFogga };
    setFoggaDeclaraciones(nextFogga);
    markRecordsDirty('fogga_declaraciones', [dec.id]);
    return dec;
  };

  const deleteFoggaDeclaracion = (id: string) => {
    const live = getLiveState();
    const nextFogga = live.foggaDeclaraciones.filter((item) => item.id !== id);
    currentStateRef.current = { ...live, foggaDeclaraciones: nextFogga };
    setFoggaDeclaraciones(nextFogga);
  };

  const confirmarFoggaPresentada = (
    campanaInicio: number,
    numeroEntrada?: string,
    fechaPresentacion?: string
  ) => {
    const today = fechaPresentacion || getLocalIsoDate();
    const live = getLiveState();
    const existing = live.foggaDeclaraciones.find((d) => d.campanaInicio === campanaInicio);
    let targetId: string;
    let nextFogga: FoggaMr441bDeclaracion[];

    if (existing) {
      targetId = existing.id;
      nextFogga = live.foggaDeclaraciones.map((d) =>
        d.campanaInicio === campanaInicio
          ? {
              ...d,
              estado: 'presentada' as const,
              confirmadaPresentada: true,
              fechaPresentacion: d.fechaPresentacion || today,
              numeroEntrada: numeroEntrada || d.numeroEntrada,
            }
          : d
      );
    } else {
      const { declaracion } = generateFoggaDraftFromVendimia(campanaInicio, {
        entradasUva: live.entradasUva,
        parcelas: live.parcelas,
        bodegaConfig: live.bodegaConfig,
        existingFogga: live.foggaDeclaraciones,
      });
      targetId = declaracion.id;
      nextFogga = [
        {
          ...declaracion,
          estado: 'presentada' as const,
          confirmadaPresentada: true,
          fechaPresentacion: today,
          numeroEntrada: numeroEntrada || declaracion.numeroEntrada,
        },
        ...live.foggaDeclaraciones,
      ].sort((a, b) => b.campanaInicio - a.campanaInicio);
    }

    currentStateRef.current = { ...live, foggaDeclaraciones: nextFogga };
    setFoggaDeclaraciones(nextFogga);
    markRecordsDirty('fogga_declaraciones', [targetId]);
  };

  const upsertInfoviDeclaracion = (dec: InfoviDeclaracion): InfoviDeclaracion => {
    const live = getLiveState();
    const idx = live.infoviDeclaraciones.findIndex((item) => item.id === dec.id);
    const nextInfovi =
      idx >= 0
        ? live.infoviDeclaraciones.map((item, i) => (i === idx ? dec : item))
        : [dec, ...live.infoviDeclaraciones].sort((a, b) => {
            if (b.campanaInicio !== a.campanaInicio) return b.campanaInicio - a.campanaInicio;
            return a.mes === 'JULIO' ? -1 : 1;
          });
    currentStateRef.current = { ...live, infoviDeclaraciones: nextInfovi };
    setInfoviDeclaraciones(nextInfovi);
    markRecordsDirty('infovi_declaraciones', [dec.id]);
    return dec;
  };

  const deleteInfoviDeclaracion = (id: string) => {
    const live = getLiveState();
    const nextInfovi = live.infoviDeclaraciones.filter((item) => item.id !== id);
    currentStateRef.current = { ...live, infoviDeclaraciones: nextInfovi };
    setInfoviDeclaraciones(nextInfovi);
  };

  const confirmarInfoviPresentada = (campanaInicio: number, mes: InfoviMesPeriodo) => {
    const today = getLocalIsoDate();
    const live = getLiveState();
    const existing = live.infoviDeclaraciones.find(
      (d) => d.campanaInicio === campanaInicio && d.mes === mes
    );
    let targetId: string;
    let nextInfovi: InfoviDeclaracion[];

    if (existing) {
      targetId = existing.id;
      nextInfovi = live.infoviDeclaraciones.map((d) =>
        d.id === existing.id
          ? {
              ...d,
              estado: 'presentada' as const,
              estadoInfovi: 'CERRADA' as const,
              cerradoPor: d.cerradoPor || 'INSTALACIÓN',
              confirmadaPresentada: true,
              fechaUltGrabacion: d.fechaUltGrabacion || today,
              fechaRecepcion: d.fechaRecepcion || today,
            }
          : d
      );
    } else {
      const { declaracion } = generateInfoviDraftFromWinery(campanaInicio, mes, {
        entradasUva: live.entradasUva,
        elaboraciones: live.elaboraciones,
        embotellados: live.embotellados,
        salidas: live.salidas,
        depositos: live.depositos,
        parcelas: live.parcelas,
        bodegaConfig: live.bodegaConfig,
        existingInfovi: live.infoviDeclaraciones,
      });
      targetId = declaracion.id;
      nextInfovi = [
        {
          ...declaracion,
          estado: 'presentada' as const,
          estadoInfovi: 'CERRADA' as const,
          cerradoPor: 'INSTALACIÓN',
          confirmadaPresentada: true,
          fechaUltGrabacion: today,
          fechaRecepcion: today,
        },
        ...live.infoviDeclaraciones,
      ].sort((a, b) => {
        if (b.campanaInicio !== a.campanaInicio) return b.campanaInicio - a.campanaInicio;
        return a.mes === 'JULIO' ? -1 : 1;
      });
    }

    currentStateRef.current = { ...live, infoviDeclaraciones: nextInfovi };
    setInfoviDeclaraciones(nextInfovi);
    markRecordsDirty('infovi_declaraciones', [targetId]);
  };

  const resetFloorPlanPositions = () => {
    setDepositos((prev) =>
      prev.map((d, idx) => {
        const base = initialDepositos.find((b) => b.id === d.id);
        if (base?.plano) {
          return { ...d, plano: base.plano };
        }
        return {
          ...d,
          plano: {
            x: 685,
            y: 310 + (idx % 5) * 70,
            zona: 'nave',
            forma:
              d.tipoRecipiente.includes('Barrica')
                ? 'barrica'
                : d.tipoRecipiente === 'Ánfora'
                ? 'anfora'
                : 'cilindro',
          },
        };
      })
    );
  };

  // Export full JSON database backup
  const exportDatabaseJSON = (): string => {
    const dbBackup = {
      version: '3.1',
      exportDate: new Date().toISOString(),
      bodegaConfig,
      parcelas,
      depositos,
      entradasUva,
      elaboraciones,
      embotellados,
      salidas,
      insumosMovimientos,
      analiticas,
      appccAgua,
      appccLimpieza,
      appccResiduos,
      appccPlagasMant,
      appccProveedores,
      appccIncidencias,
      aeatSumaAnterior,
      aeatMateriasPrimas,
      aeatProductoElaborado,
      mrL1SumaEntradas,
      mrL1SumaSalidas,
      mrL1Entradas,
      mrL1Salidas,
      mrL2SumaAnterior,
      mrL2Entradas,
      mrL2Salidas,
      mrL3SumaAnterior,
      mrL3Movimientos,
      mrL4Practicas,
      mrL5Procesos,
      foggaDeclaraciones,
      infoviDeclaraciones,
    };
    return JSON.stringify(dbBackup, null, 2);
  };

  const importDatabaseJSON = (jsonStr: string): { ok: boolean; error?: string } => {
    try {
      const parsed = JSON.parse(jsonStr);
      if (!parsed || typeof parsed !== 'object') {
        return { ok: false, error: 'El archivo no tiene un formato JSON válido de copia de seguridad.' };
      }

      const rawDeps = Array.isArray(parsed.depositos) ? (parsed.depositos as Deposito[]) : initialDepositos;
      const normalizedDeps = rawDeps.map((d, idx) => {
        const baseMatch = initialDepositos.find((b) => b.id === d.id);
        return sanitizeDepositoEmptyState({
          ...d,
          nombre: sanitizeDepositoNombre(d.nombre),
          tipoRecipiente: normalizeTipoRecipiente(d.tipoRecipiente),
          plano: d.plano || baseMatch?.plano || {
            x: 680 + (idx % 3) * 65,
            y: 300 + Math.floor(idx / 3) * 80,
            zona: 'nave',
            forma: normalizeTipoRecipiente(d.tipoRecipiente).includes('Barrica')
              ? 'barrica'
              : normalizeTipoRecipiente(d.tipoRecipiente) === 'Ánfora'
              ? 'anfora'
              : 'cilindro',
          },
        });
      });

      const importedState: WineryDatabaseState = {
        bodegaConfig: parsed.bodegaConfig && typeof parsed.bodegaConfig === 'object'
          ? { ...initialBodegaConfig, ...parsed.bodegaConfig }
          : initialBodegaConfig,
        parcelas: Array.isArray(parsed.parcelas) ? parsed.parcelas : [],
        depositos: normalizedDeps,
        entradasUva: Array.isArray(parsed.entradasUva) ? parsed.entradasUva : [],
        elaboraciones: Array.isArray(parsed.elaboraciones) ? parsed.elaboraciones : [],
        embotellados: Array.isArray(parsed.embotellados) ? parsed.embotellados : [],
        salidas: Array.isArray(parsed.salidas) ? parsed.salidas : [],
        insumosMovimientos: Array.isArray(parsed.insumosMovimientos) ? parsed.insumosMovimientos : [],
        analiticas: Array.isArray(parsed.analiticas) ? parsed.analiticas : [],
        appccAgua: Array.isArray(parsed.appccAgua) ? parsed.appccAgua : [],
        appccLimpieza: Array.isArray(parsed.appccLimpieza) ? parsed.appccLimpieza : [],
        appccResiduos: Array.isArray(parsed.appccResiduos) ? parsed.appccResiduos : [],
        appccPlagasMant: Array.isArray(parsed.appccPlagasMant) ? parsed.appccPlagasMant : [],
        appccProveedores: Array.isArray(parsed.appccProveedores) ? parsed.appccProveedores : [],
        appccIncidencias: Array.isArray(parsed.appccIncidencias) ? parsed.appccIncidencias : [],
        aeatSumaAnterior: parsed.aeatSumaAnterior || initialAeatMateriasPrimasSumaAnterior,
        aeatMateriasPrimas: Array.isArray(parsed.aeatMateriasPrimas) ? parsed.aeatMateriasPrimas : [],
        aeatProductoElaborado: Array.isArray(parsed.aeatProductoElaborado) ? parsed.aeatProductoElaborado : [],
        mrL1SumaEntradas: parsed.mrL1SumaEntradas || initialMedioRuralL1SumaAnteriorEntradas,
        mrL1SumaSalidas: parsed.mrL1SumaSalidas || initialMedioRuralL1SumaAnteriorSalidas,
        mrL1Entradas: Array.isArray(parsed.mrL1Entradas) ? parsed.mrL1Entradas : [],
        mrL1Salidas: Array.isArray(parsed.mrL1Salidas) ? parsed.mrL1Salidas : [],
        mrL2SumaAnterior: parsed.mrL2SumaAnterior || initialMedioRuralL2SumaAnterior,
        mrL2Entradas: Array.isArray(parsed.mrL2Entradas) ? parsed.mrL2Entradas : [],
        mrL2Salidas: Array.isArray(parsed.mrL2Salidas) ? parsed.mrL2Salidas : [],
        mrL3SumaAnterior: parsed.mrL3SumaAnterior || initialMedioRuralL3SumaAnterior,
        mrL3Movimientos: Array.isArray(parsed.mrL3Movimientos) ? parsed.mrL3Movimientos : [],
        mrL4Practicas: Array.isArray(parsed.mrL4Practicas) ? parsed.mrL4Practicas : [],
        mrL5Procesos: Array.isArray(parsed.mrL5Procesos) ? parsed.mrL5Procesos : [],
        foggaDeclaraciones: Array.isArray(parsed.foggaDeclaraciones)
          ? parsed.foggaDeclaraciones
          : initialFoggaDeclaraciones,
        infoviDeclaraciones: Array.isArray(parsed.infoviDeclaraciones)
          ? parsed.infoviDeclaraciones
          : initialInfoviDeclaraciones,
      };

      // Clear knownSyncedIds so none of the restored records are treated as remotely deleted
      knownSyncedIdsRef.current = {};
      pendingDeletesRef.current = {};
      persistKnownSyncedIds();

      prevSnapshotRef.current = buildSerializedSnapshot(importedState);
      currentStateRef.current = importedState;

      setBodegaConfig(importedState.bodegaConfig);
      setParcelas(importedState.parcelas);
      setDepositos(importedState.depositos);
      setEntradasUva(importedState.entradasUva);
      setElaboraciones(importedState.elaboraciones);
      setEmbotellados(importedState.embotellados);
      setSalidas(importedState.salidas);
      setInsumosMovimientos(importedState.insumosMovimientos);
      setAnaliticas(importedState.analiticas);
      setAppccAgua(importedState.appccAgua);
      setAppccLimpieza(importedState.appccLimpieza);
      setAppccResiduos(importedState.appccResiduos);
      setAppccPlagasMant(importedState.appccPlagasMant);
      setAppccProveedores(importedState.appccProveedores);
      setAppccIncidencias(importedState.appccIncidencias);
      setAeatSumaAnterior(importedState.aeatSumaAnterior);
      setAeatMateriasPrimas(importedState.aeatMateriasPrimas);
      setAeatProductoElaborado(importedState.aeatProductoElaborado);
      setMrL1SumaEntradas(importedState.mrL1SumaEntradas);
      setMrL1SumaSalidas(importedState.mrL1SumaSalidas);
      setMrL1Entradas(importedState.mrL1Entradas);
      setMrL1Salidas(importedState.mrL1Salidas);
      setMrL2SumaAnterior(importedState.mrL2SumaAnterior);
      setMrL2Entradas(importedState.mrL2Entradas);
      setMrL2Salidas(importedState.mrL2Salidas);
      setMrL3SumaAnterior(importedState.mrL3SumaAnterior);
      setMrL3Movimientos(importedState.mrL3Movimientos);
      setMrL4Practicas(importedState.mrL4Practicas);
      setMrL5Procesos(importedState.mrL5Procesos);
      setFoggaDeclaraciones(importedState.foggaDeclaraciones);
      setInfoviDeclaraciones(importedState.infoviDeclaraciones);

      queueExistingOperationalRecordsForSync(importedState);
      void saveIdbSafetySnapshot(importedState);
      if (isSupabaseConfigured && (typeof navigator === 'undefined' || navigator.onLine)) {
        void syncWithCloud(true);
      }

      return { ok: true };
    } catch {
      return { ok: false, error: 'No se pudo leer el archivo JSON de copia de seguridad.' };
    }
  };

  return (
    <WineryContext.Provider
      value={{
        bodegaConfig,
        updateBodegaConfig,
        parcelas,
        addParcela,
        updateParcela,
        deleteParcela,
        depositos,
        addDeposito,
        updateDeposito,
        deleteDeposito,
        entradasUva,
        addEntradaUva,
        addEntradasUvaBatch,
        updateEntradaUva,
        deleteEntradaUva,
        elaboraciones,
        addElaboracion,
        addElaboracionMulti,
        updateElaboracion,
        deleteElaboracion,
        embotellados,
        addEmbotellado,
        updateEmbotellado,
        deleteEmbotellado,
        salidas,
        addSalida,
        updateSalida,
        deleteSalida,
        insumosMovimientos,
        addMovimientoInsumo,
        updateMovimientoInsumo,
        deleteMovimientoInsumo,
        insumoStockSummary,
        analiticas,
        addAnalitica,
        addAnaliticasBatch,
        updateAnalitica,
        deleteAnalitica,
        appccAgua,
        addAppccAgua,
        updateAppccAgua,
        deleteAppccAgua,
        appccLimpieza,
        addAppccLimpieza,
        updateAppccLimpieza,
        toggleAppccLimpiezaCelda,
        deleteAppccLimpieza,
        appccResiduos,
        addAppccResiduo,
        updateAppccResiduo,
        deleteAppccResiduo,
        appccPlagasMant,
        addAppccPlagaMant,
        updateAppccPlagaMant,
        deleteAppccPlagaMant,
        appccProveedores,
        addAppccProveedor,
        updateAppccProveedor,
        deleteAppccProveedor,
        appccIncidencias,
        addAppccIncidencia,
        updateAppccIncidencia,
        deleteAppccIncidencia,
        generarRegistrosMesAppcc,
        aeatSumaAnterior,
        updateAeatSumaAnterior,
        aeatMateriasPrimas,
        addAeatMateriaPrima,
        updateAeatMateriaPrima,
        deleteAeatMateriaPrima,
        syncAeatMateriasPrimasFromVendimia,
        aeatProductoElaborado,
        addAeatProductoElaborado,
        updateAeatProductoElaborado,
        deleteAeatProductoElaborado,
        syncAeatProductoElaboradoFromBodega,
        mrL1SumaEntradas,
        updateMrL1SumaEntradas,
        mrL1SumaSalidas,
        updateMrL1SumaSalidas,
        mrL1Entradas,
        addMrL1Entrada,
        updateMrL1Entrada,
        deleteMrL1Entrada,
        mrL1Salidas,
        addMrL1Salida,
        updateMrL1Salida,
        deleteMrL1Salida,
        mrL2SumaAnterior,
        updateMrL2SumaAnterior,
        mrL2Entradas,
        addMrL2Entrada,
        updateMrL2Entrada,
        deleteMrL2Entrada,
        mrL2Salidas,
        addMrL2Salida,
        updateMrL2Salida,
        deleteMrL2Salida,
        mrL3SumaAnterior,
        updateMrL3SumaAnterior,
        mrL3Movimientos,
        addMrL3Movimiento,
        updateMrL3Movimiento,
        deleteMrL3Movimiento,
        mrL4Practicas,
        addMrL4Practica,
        updateMrL4Practica,
        deleteMrL4Practica,
        mrL5Procesos,
        addMrL5Proceso,
        updateMrL5Proceso,
        deleteMrL5Proceso,
        syncMedioRuralLibro,
        foggaDeclaraciones,
        upsertFoggaDeclaracion,
        deleteFoggaDeclaracion,
        confirmarFoggaPresentada,
        infoviDeclaraciones,
        upsertInfoviDeclaracion,
        deleteInfoviDeclaracion,
        confirmarInfoviPresentada,
        checkReferentialIntegrity,
        syncStatus,
        hasPendingSync,
        lastSyncAt,
        syncError,
        isSupabaseReady: isSupabaseConfigured,
        syncWithCloud,
        resetFloorPlanPositions,
        exportDatabaseJSON,
        importDatabaseJSON,
      }}
    >
      {children}
    </WineryContext.Provider>
  );
};

export const useWinery = () => {
  const ctx = useContext(WineryContext);
  if (!ctx) {
    throw new Error('useWinery must be used within a WineryProvider');
  }
  return ctx;
};
