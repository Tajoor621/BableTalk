import { pinTranslation, listTranslations, removeTranslation } from '../src/translate/saved';
import { requireSql } from '../src/native';
jest.mock('../src/native', () => ({ requireSql: jest.fn() }));
const execute = jest.fn(async (_sql: string, _params: unknown[]) => ({rows: [] as unknown[]}));
beforeEach(() => {
  execute.mockClear();
  (requireSql as jest.Mock).mockReturnValue({execute});
});
it('writes only explicitly pinned, nonempty pairs using bound SQL values', async () => {
  await expect(pinTranslation('eng','urd','', 'جواب')).rejects.toThrow();
  expect(execute).not.toHaveBeenCalled();
  await pinTranslation('eng','urd',"It's OK",'ٹھیک ہے');
  const [query, values] = execute.mock.calls[1];
  expect(query).toContain('INSERT OR IGNORE');
  expect(query).not.toContain("It's OK");
  expect(values.slice(1,5)).toEqual(['eng','urd',"It's OK",'ٹھیک ہے']);
});
it('opens and removes only the selected saved translation', async () => {
  await listTranslations();
  await removeTranslation('item-123');
  expect(execute.mock.calls[1][0]).toContain('SELECT * FROM saved_translations');
  expect(execute.mock.calls[3]).toEqual(['DELETE FROM saved_translations WHERE id=?', ['item-123']]);
});
