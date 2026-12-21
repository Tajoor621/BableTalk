import { requireSql } from '../native';
import { isLanguage, Language } from '../linguistics/languages';
import { newId } from '../storage/sessions';

export type SavedTranslation = {
  id: string;
  source: Language;
  target: Language;
  input: string;
  output: string;
  saved_at: number;
};
const schema = 'CREATE TABLE IF NOT EXISTS saved_translations (id TEXT PRIMARY KEY, source TEXT NOT NULL, target TEXT NOT NULL, input TEXT NOT NULL, output TEXT NOT NULL, saved_at INTEGER NOT NULL, UNIQUE(source,target,input,output))';

export async function listTranslations(): Promise<SavedTranslation[]> {
  const db = requireSql();
  await db.execute(schema, []);
  const { rows } = await db.execute('SELECT * FROM saved_translations ORDER BY saved_at DESC', []);
  return (rows as unknown as SavedTranslation[]).filter(row => isLanguage(row.source) && isLanguage(row.target));
}
export async function pinTranslation(source: Language, target: Language, input: string, output: string) {
  if (!input.trim() || !output.trim()) {
    throw new Error('Translate a phrase before saving it.');
  }
  const db = requireSql();
  await db.execute(schema, []);
  await db.execute(
    'INSERT OR IGNORE INTO saved_translations (id,source,target,input,output,saved_at) VALUES(?,?,?,?,?,?)',
    [newId(), source, target, input, output, Date.now()],
  );
}
export async function removeTranslation(id: string) {
  const db = requireSql();
  await db.execute(schema, []);
  await db.execute('DELETE FROM saved_translations WHERE id=?', [id]);
}
