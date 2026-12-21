import { languages, Language, supportsSpeechInput, supportsPhoto } from '../src/linguistics/languages';
import { readFileSync } from 'fs';

const codes = Object.keys(languages) as Language[];
it('has 59 distinct ML Kit translation languages and a separate Pashto transcript option', () => {
  expect(codes).toHaveLength(60);
  expect(codes.filter(code => languages[code].translation)).toHaveLength(59);
  expect(new Set(codes.map(code => languages[code].tag)).size).toBe(60);
  expect(languages.pus.translation).toBe(false);
});
it('matches the bundled Whisper language table without exposing unsupported speech options', () => {
  const source = readFileSync('node_modules/whisper.rn/cpp/whisper.cpp', 'utf8');
  const tags = new Set([...source.matchAll(/\{ "([a-z]+)",\s+\{\s*\d+,\s+"/g)].map(m => m[1]));
  for (const code of codes) expect(supportsSpeechInput(code)).toBe(tags.has(languages[code].tag));
  expect(codes.filter(supportsSpeechInput)).toHaveLength(58);
  expect(codes.filter(supportsPhoto)).toEqual(['eng', 'urd', 'ara', 'cmn', 'pus']);
});
