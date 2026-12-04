/**
 * Pre-filtrado OFFLINE en el dispositivo (opcional pero recomendado).
 *
 * El backend sigue siendo la autoridad de clasificación, pero tener el
 * arancel en SQLite permite:
 *   - mostrar candidatos al instante mientras el LLM responde;
 *   - funcionar sin red para consultar códigos y descripciones;
 *   - reducir a ~40 candidatos el envío al servidor.
 *
 * El archivo arancel.db se genera con backend/scripts/build_index.py y se
 * empaqueta en assets/ (o se descarga en el primer arranque).
 */
import * as SQLite from 'expo-sqlite';
import { Asset } from 'expo-asset';
// Desde SDK 54 la API "clásica" de expo-file-system vive en /legacy.
import * as FileSystem from 'expo-file-system/legacy';

const DB_NAME = 'arancel.db';
let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

async function ensureDatabase(): Promise<SQLite.SQLiteDatabase> {
  if (dbPromise) return dbPromise;

  dbPromise = (async () => {
    const dir = `${FileSystem.documentDirectory}SQLite/`;
    const target = `${dir}${DB_NAME}`;
    const info = await FileSystem.getInfoAsync(target);
    if (!info.exists) {
      await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
      const asset = Asset.fromModule(require('../../assets/arancel.db'));
      await asset.downloadAsync();
      if (asset.localUri) {
        await FileSystem.copyAsync({ from: asset.localUri, to: target });
      }
    }
    const db = await SQLite.openDatabaseAsync(DB_NAME);
    // FTS5 viene compilado en expo-sqlite (Android/iOS).
    return db;
  })();

  return dbPromise;
}

export interface LocalCode {
  codigo: string;
  descripcion: string;
  nivel: string;
  av: string | null;
  is_residual: number;
  path: string;
}

/**
 * Equivalente móvil del pre-filtrado del backend. `bm25(codes_fts)` devuelve
 * un score negativo: cuanto más negativo, mejor. Se normaliza a 0..1.
 */
export async function localPrefilter(query: string, limit = 40): Promise<LocalCode[]> {
  const db = await ensureDatabase();
  // FTS5 MATCH tiene su propia sintaxis: si el usuario escribe comillas,
  // guiones o paréntesis, la consulta puede fallar. Extraemos tokens y los
  // citamos, uniéndolos con OR (recall alto; el ranking lo pone bm25).
  const tokens = query
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((t) => t.length >= 2)
    .slice(0, 24);
  if (tokens.length === 0) return [];
  const match = tokens.map((t) => `"${t}"`).join(' OR ');

  const rows = await db.getAllAsync<LocalCode>(
    `SELECT c.codigo, c.descripcion, c.nivel, c.av, c.is_residual, c.path
       FROM codes_fts f
       JOIN codes c ON c.rowid = f.rowid
      WHERE codes_fts MATCH ?
      ORDER BY bm25(codes_fts)
      LIMIT ?`,
    [match, limit],
  );
  return rows;
}

export async function getLocalCode(codigo: string): Promise<LocalCode | null> {
  const db = await ensureDatabase();
  const digits = codigo.replace(/\D/g, '');
  return db.getFirstAsync<LocalCode>(
    'SELECT codigo, descripcion, nivel, av, is_residual, path FROM codes WHERE digits = ?',
    [digits],
  );
}
