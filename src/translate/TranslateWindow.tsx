import React, { useEffect, useRef, useState } from 'react';
import {
  AppState,
  DeviceEventEmitter,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { PERMISSIONS, request, RESULTS } from 'react-native-permissions';
import { Pipeline } from '../audio/pipeline';
import { Language, languages, coreLanguages, supportsPhoto, supportsSpeechInput, scriptNotice, sentenceChunks } from '../linguistics/languages';
import { requireLocal } from '../native';
import phrases from './phrases.json';
import { listTranslations, pinTranslation, removeTranslation, SavedTranslation } from './saved';
import { downloadModels } from '../models/store';
import {
  type ChineseScript,
  importTranscript,
  pickPhoto,
  pickText,
  screenAudioAvailable,
  screenAudioSource,
  translateDocument,
} from './media';

const options = Object.keys(languages) as Language[];
const modes = ['Text', 'Photo', 'Recording', 'Live voice', 'Screen audio'] as const;
type Mode = typeof modes[number];

function Choice({ label, onPress, disabled, selected }: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  selected?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled, selected }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.button, selected && styles.selected, disabled && styles.disabled]}
    >
      <Text style={styles.buttonText}>{label}</Text>
    </Pressable>
  );
}

export function TranslateWindow({ initialSource, initialTarget, chineseNote = false, onClose }: {
  initialSource: Language;
  initialTarget: Language;
  chineseNote?: boolean;
  onClose: () => void;
}) {
  const [mode, setMode] = useState<Mode>(chineseNote ? 'Photo' : 'Text');
  const [cantonese, setCantonese] = useState(false);
  const [mixedPrint, setMixedPrint] = useState(true);
  const [chineseScript, setChineseScript] = useState<ChineseScript>('simplified');
  const [source, setSource] = useState(initialSource);
  const [target, setTarget] = useState(initialTarget);
  const [input, setInput] = useState('');
  const [output, setOutput] = useState('');
  const [busy, setBusy] = useState(false);
  const [recording, setRecording] = useState(false);
  const [playing, setPlaying] = useState(false);
  const playback = useRef(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [picker, setPicker] = useState<'From' | 'To' | null>(null);
  const [query, setQuery] = useState('');
  const [library, setLibrary] = useState<'phrases' | 'saved' | null>(null);
  const [saved, setSaved] = useState<SavedTranslation[]>([]);
  const [phraseQuery, setPhraseQuery] = useState('');
  const [rate, setRate] = useState(1);
  const [large, setLarge] = useState(false);
  const operation = useRef(false);
  const live = useRef<{ pipeline: Pipeline; screen: boolean } | null>(null);
  const work = useRef<Promise<void>>(Promise.resolve());
  const mounted = useRef(true);
  const canTranslate = source === target ||
    (languages[source].translation && languages[target].translation);
  const speechTranslation = source === 'pus' && target === 'eng' &&
    (mode === 'Recording' || mode === 'Live voice' || mode === 'Screen audio');
  const locked = busy || recording;
  const speechInput = supportsSpeechInput(source);
  const photoInput = supportsPhoto(source);
  const phraseRows = (phrases as (Partial<Record<Language, string>> & { category: string })[])
    .filter(row => row[source] && row[target] && (row.category + ' ' + row[source] + ' ' + row[target]).toLowerCase().includes(phraseQuery.toLowerCase()));
  const chineseSpeech = source === 'cmn' &&
    (mode === 'Recording' || mode === 'Live voice' || mode === 'Screen audio');

  function report(reason: unknown) {
    if (mounted.current) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  }

  async function run(task: () => Promise<void>) {
    if (operation.current) {
      return;
    }
    operation.current = true;
    setBusy(true);
    setError('');
    try {
      await task();
    } catch (reason) {
      setStatus('');
      report(reason);
    } finally {
      operation.current = false;
      if (mounted.current) {
        setBusy(false);
      }
    }
  }

  async function stop(flush: boolean) {
    const current = live.current;
    if (!current) {
      return;
    }
    try {
      await current.pipeline.stop(flush);
      await work.current;
    } finally {
      if (live.current === current) {
        live.current = null;
      }
      if (mounted.current) {
        setRecording(false);
        setStatus('Capture finished. Review the transcript below.');
      }
    }
  }

  useEffect(() => {
    mounted.current = true;
    const ended = DeviceEventEmitter.addListener('BabelScreenEnded', (message: string) => {
      if (live.current?.screen) {
        report(message);
        void stop(true).catch(report);
      }
    });
    const state = AppState.addEventListener('change', value => {
      if (value !== 'active' && playback.current) {
        playback.current = false;
        void requireLocal().stopSpeech().catch(report);
      }
      if (value !== 'active' && live.current && !live.current.screen) {
        void stop(true).catch(report);
      }
    });
    return () => {
      mounted.current = false;
      ended.remove();
      state.remove();
      void stop(false).catch(() => {});
    };
    // The listeners read the current capture through its ref.
  }, []);

  function updateInput(value: string) {
    setInput(value);
    setOutput('');
  }

  async function start(screen: boolean) {
    if (live.current) {
      return;
    }
    if (!speechInput) {
      throw new Error('Choose a supported speech language or use text input.');
    }
    setStatus('Preparing speech recognition…');
    const permission = Platform.OS === 'ios' ? PERMISSIONS.IOS.MICROPHONE : PERMISSIONS.ANDROID.RECORD_AUDIO;
    if ((await request(permission)) !== RESULTS.GRANTED) {
      throw new Error('Allow audio recording in device Settings to use this input.');
    }
    let translateLive = canTranslate;
    if (translateLive && source !== target) {
      try {
        translateLive = await requireLocal().pairReady(languages[source].tag, languages[target].tag);
      } catch {
        translateLive = false;
      }
    }
    if (!screen && AppState.currentState !== 'active') {
      throw new Error('Return to BabelTalk before starting live voice capture.');
    }
    let hasTranscript = false;
    work.current = Promise.resolve();
    const pipeline = new Pipeline({
      onText: segment => {
        if (!mounted.current) {
          return;
        }
        if (!hasTranscript) {
          updateInput(segment.text);
          hasTranscript = true;
        } else {
          setInput(previous => previous + '\n' + segment.text);
        }
        if (speechTranslation) {
          if (segment.englishTranslation) {
            const translated = segment.englishTranslation;
            setOutput(previous => previous ? previous + '\n' + translated : translated);
          } else {
            setOutput(previous => previous ? previous + '\n[Translation unavailable]' : '[Translation unavailable]');
            report('A Pashto segment has no English translation. Review the source transcript.');
          }
        } else if (translateLive) {
          work.current = work.current.then(async () => {
            if (!mounted.current) {
              return;
            }
            const result = await translateDocument(segment.text, source, target);
            if (mounted.current) {
              setOutput(previous => previous ? previous + '\n' + result : result);
            }
          }).catch(reason => {
            if (mounted.current) {
              setOutput(previous => previous ? previous + '\n[Translation unavailable]' : '[Translation unavailable]');
            }
            report(reason);
          });
        }
      },
      onVad: () => {},
      onError: reason => {
        report(reason);
        void stop(false).catch(report);
      },
    }, { language: source, source: screen ? screenAudioSource() : undefined, translatePashtoSpeech: speechTranslation, cantonese: chineseSpeech && cantonese });
    live.current = { pipeline, screen };
    try {
      await pipeline.start();
      if (!mounted.current || live.current?.pipeline !== pipeline) {
        return;
      }
      setRecording(true);
      setStatus(translateLive || speechTranslation
        ? screen ? 'Screen audio is active. Return here or use Android’s screen-sharing controls to stop.' : 'Listening to the phone microphone…'
        : canTranslate ? 'Transcribing. Download the selected pair to translate afterwards.' : 'Transcribing for review.');
    } catch (reason) {
      await stop(false);
      throw reason;
    }
  }

  async function loadInput(camera = false) {
    setStatus(mode === 'Recording' ? 'Choose an audio or video file…' : 'Choose a file…');
    if (mode === 'Recording') {
      if (!speechInput) { throw new Error('Speech input is not yet supported for this language.'); }
      const result = await importTranscript(source, speechTranslation, chineseSpeech && cantonese, percent => {
        setStatus(`Transcribing recording… ${percent}%`);
      });
      if (!result) {
        setStatus('');
        return;
      }
      updateInput(result.text);
      setOutput(result.english);
      if (speechTranslation && !result.english) {
        report('English speech translation could not finish. The Pashto transcript is available.');
      }
      setStatus('Review the transcript below.');
      return;
    }
    if (mode === 'Photo' && !photoInput) { throw new Error('Photo recognition is unavailable for this language.'); }
    if (mode === 'Photo') { setStatus('Choose a clear photo. Reading text can take a moment…'); }
    const value = mode === 'Photo' ? await pickPhoto(source, chineseScript, camera, mixedPrint) : await pickText();
    if (value === null) {
      setStatus('');
      return;
    }
    if (!value.trim()) {
      throw new Error('No readable text was found in the selected file.');
    }
    updateInput(value);
    if (mode === 'Photo' && canTranslate) {
      const visible = value.replace(/\s/g, '');
      const content = visible.match(/[\p{L}\p{N}]/gu)?.length || 0;
      const lines = value.trim().split(/\n+/);
      const fragmented = lines.filter(line => {
        const words = line.trim().split(/\s+/);
        return words.length >= 4 && words.filter(word => word.length === 1).length > words.length / 2;
      });
      if (content < visible.length * 0.58 || (lines.length >= 3 && fragmented.length >= lines.length * 0.3)) {
        setStatus('Some text looks unclear. Review it before translating, or retake a closer photo with the page flat.');
        return;
      }
      setStatus('Photo text recognized. Translating…');
      setOutput(await translateDocument(value, source, target));
      setStatus('Review the photo text and translation below.');
    } else {
      setStatus('Review the imported text below.');
    }
  }

  async function play(value: string, language: Language) {
    const local = requireLocal();
    playback.current = true;
    setPlaying(true);
    try {
      await local.initSpeech();
      for (const chunk of sentenceChunks(value)) {
        if (!playback.current) {
          break;
        }
        await local.speakAtRate(chunk, languages[language].tag, 'speaker', rate);
      }
    } catch (reason) {
      if (playback.current) {
        throw reason;
      }
    } finally {
      playback.current = false;
      if (mounted.current) {
        setPlaying(false);
      }
    }
  }

  function selectLanguage(label: 'From' | 'To', value: Language, select: (language: Language) => void) {
    const open = picker === label;
    const matching = options.filter(code =>
      [languages[code].name, languages[code].native, languages[code].tag].join(' ').toLowerCase().includes(query.toLowerCase()));
    return (
      <View>
        <Text style={styles.label}>{label}</Text>
        <Choice label={languages[value].name + ' · ' + languages[value].native + (open ? ' ▴' : ' ▾')}
          disabled={locked} selected={open} onPress={() => { setPicker(open ? null : label); setQuery(''); }} />
        {open && (
          <View style={styles.picker}>
            <TextInput accessibilityLabel={'Search ' + label + ' language'} placeholder="Search 60 languages" placeholderTextColor="#a5b9cb"
              style={styles.search} value={query} onChangeText={setQuery} />
            <View style={styles.row}>
              {(query ? matching : [...new Set<Language>([...coreLanguages, ...options])]).map(language => (
                <Choice key={language} label={languages[language].name} selected={language === value} disabled={locked}
                  onPress={() => { select(language); setPicker(null); setOutput(''); setError(''); setStatus(''); }} />
              ))}
            </View>
            {!matching.length && <Text style={styles.note}>No matching language.</Text>}
          </View>
        )}
      </View>
    );
  }

  function loadPair(a: Language, b: Language, original: string, translated: string) {
    setSource(a);
    setTarget(b);
    setInput(original);
    setOutput(translated);
    setMode('Text');
    setLibrary(null);
    setPicker(null);
    setError('');
    setStatus('Review this saved phrase before using it.');
  }

  const warning = scriptNotice(input, source);
  return (
    <Modal visible animationType="slide" onRequestClose={() => { if (!locked) onClose(); }}>
      <SafeAreaView style={styles.screen}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <View style={styles.row}>
            <Text accessibilityRole="header" style={styles.title}>Translate</Text>
            <Choice label="Close" disabled={locked} onPress={onClose} />
          </View>
          <View style={styles.row}>
            {modes.map(item => (
              <Choice key={item} label={item} selected={mode === item} disabled={locked}
                onPress={() => { setMode(item); setError(''); setStatus(''); }} />
            ))}
          </View>
          {selectLanguage('From', source, setSource)}
          {selectLanguage('To', target, setTarget)}
          <View style={styles.row}>
            <Choice label="Swap languages" disabled={locked} onPress={() => {
              setSource(target); setTarget(source); setInput(output || input); setOutput(''); setError(''); setStatus('');
            }} />
            <Choice label="Phrasebook" selected={library === 'phrases'} disabled={locked} onPress={() => { setLibrary(library === 'phrases' ? null : 'phrases'); setPhraseQuery(''); }} />
            <Choice label="Pinned" selected={library === 'saved'} disabled={locked} onPress={() => {
              if (library === 'saved') { setLibrary(null); return; }
              void run(async () => { setSaved(await listTranslations()); setLibrary('saved'); });
            }} />
          </View>
          {library === 'phrases' && (
            <View style={styles.picker}>
              <Text style={styles.label}>Offline phrasebook</Text>
              <TextInput accessibilityLabel="Search phrases" placeholder="Search phrases" placeholderTextColor="#a5b9cb"
                style={styles.search} value={phraseQuery} onChangeText={setPhraseQuery} editable={!locked} />
              {phraseRows.map(row => (
                <Choice key={row.eng} label={row.category + ' · ' + row[source] + ' → ' + row[target]}
                  disabled={locked} onPress={() => loadPair(source, target, row[source]!, row[target]!)} />
              ))}
              {!phraseRows.length && <Text style={styles.note}>No preset phrase for this pair or search. Try English, Urdu, Pashto, Arabic, Persian, Chinese, Hindi or Spanish.</Text>}
            </View>
          )}
          {library === 'saved' && (
            <View style={styles.picker}>
              <Text style={styles.label}>Pinned translations · saved on this device</Text>
              {!saved.length && <Text style={styles.note}>Pin a completed translation to keep it offline.</Text>}
              {saved.map(row => (
                <View key={row.id} style={styles.picker}>
                  <Text style={styles.note}>{languages[row.source].name} → {languages[row.target].name}</Text>
                  <Text style={styles.output}>{row.input}{'\n'}{row.output}</Text>
                  <View style={styles.row}>
                    <Choice label="Open" disabled={locked} onPress={() => loadPair(row.source, row.target, row.input, row.output)} />
                    <Choice label="Remove" disabled={locked} onPress={() => { void run(async () => { await removeTranslation(row.id); setSaved(await listTranslations()); }); }} />
                  </View>
                </View>
              ))}
            </View>
          )}
          {mode === 'Photo' && source === 'cmn' && (
            <View>
              <Text style={styles.label}>Chinese writing system</Text>
              <View style={styles.row}>
                <Choice label="Simplified 简体" selected={chineseScript === 'simplified'}
                  disabled={locked} onPress={() => setChineseScript('simplified')} />
                <Choice label="Traditional 繁體" selected={chineseScript === 'traditional'}
                  disabled={locked} onPress={() => setChineseScript('traditional')} />
              </View>
              <Text style={styles.note}>
                Use a sharp photo with even light. Check the recognised characters before translating, especially names and numbers.
              </Text>
            </View>
          )}
          {chineseSpeech && (
            <View>
              <Text style={styles.label}>Spoken variety</Text>
              <View style={styles.row}>
                <Choice label="Mandarin 普通话" selected={!cantonese} disabled={locked}
                  onPress={() => setCantonese(false)} />
                <Choice label="Cantonese 粵語" selected={cantonese} disabled={locked}
                  onPress={() => setCantonese(true)} />
              </View>
              {cantonese && (
                <Choice label="Download Cantonese speech model (574 MB)" disabled={locked}
                  onPress={() => {
                    void run(async () => {
                      setStatus('Preparing Cantonese speech model…');
                      await downloadModels((_file, fraction) => {
                        setStatus(`Downloading Cantonese speech model… ${Math.floor(fraction * 100)}%`);
                      }, 'cantonese');
                      setStatus('Cantonese speech model ready. Install the core speech models in Models if needed.');
                    });
                  }} />
              )}
              <Text style={styles.note}>{cantonese
                ? 'Cantonese speech is experimental. Review colloquial wording before translating.'
                : 'Mandarin uses the core speech model. Other regional varieties may need manual correction.'}</Text>
            </View>
          )}
          {!canTranslate && (
            <Text style={styles.note}>{speechTranslation
              ? 'Experimental Pashto speech to English. Corrections change the source transcript only.'
              : 'Pashto text translation is unavailable. Pashto speech can be translated to English in Recording, Live voice, or Android Screen audio.'}</Text>
          )}
          {mode === 'Screen audio' && (
            <Text style={styles.note}>
              {screenAudioAvailable
                ? 'Android captures permitted media playback after you approve sharing. Captions appear here.'
                : 'Screen audio is available on Android 10 and later. Import a saved screen recording or use Live voice on this device.'}
            </Text>
          )}
          {mode === 'Photo' && photoInput && source !== 'cmn' && (
            <Choice label={mixedPrint
              ? 'Mixed print · ' + (source === 'eng' ? 'English + Urdu' : languages[source].name + ' + English')
              : 'Single language · ' + languages[source].name}
              selected={mixedPrint} disabled={locked} onPress={() => setMixedPrint(!mixedPrint)} />
          )}
          {mode === 'Photo' && !photoInput && <Text style={styles.note}>Photo recognition supports English, Urdu, Arabic, Chinese and Pashto. Use text for this language.</Text>}
          {['Recording', 'Live voice', 'Screen audio'].includes(mode) && speechInput && !(coreLanguages as readonly Language[]).includes(source) && <Text style={styles.note}>Multilingual Whisper speech for this language is enabled but has not completed device validation. Review the transcript.</Text>}
          {['Recording', 'Live voice', 'Screen audio'].includes(mode) && !speechInput && <Text style={styles.note}>Whisper does not support speech input for this language. Use text instead.</Text>}
          <View style={styles.row}>
            {mode === 'Text'  || mode === 'Photo' || mode === 'Recording' ? (
              <Choice label={mode === 'Text' ? 'Open text file' : mode === 'Photo' ? (source === 'cmn' ? 'Read Chinese note' : 'Read photo') : 'Transcribe recording'}
                disabled={locked || (mode === 'Photo' && !photoInput) || (mode === 'Recording' && !speechInput)} onPress={() => { void run(() => loadInput()); }} />
            ) : (
              <Choice label={recording ? 'Stop capture' : 'Start capture'}
                disabled={busy || !speechInput || (mode === 'Screen audio' && !screenAudioAvailable)}
                onPress={() => {
                  void run(() => recording ? stop(true) : start(mode === 'Screen audio'));
                }} />
            )}
            {mode === 'Photo' && <Choice label="Take photo" disabled={locked || !photoInput} onPress={() => { void run(() => loadInput(true)); }} />}
            <Choice label="Check offline pair" disabled={locked || !canTranslate}
              onPress={() => { void run(async () => {
                const ready = source === target || await requireLocal().pairReady(languages[source].tag, languages[target].tag);
                setStatus(ready ? 'Selected pair is ready for offline text translation.' : 'Download the selected language pair over Wi-Fi.');
              }); }} />
            <Choice label="Download pair" disabled={locked || !canTranslate || source === target}
              onPress={() => {
                void run(async () => {
                  await requireLocal().preparePair(languages[source].tag, languages[target].tag);
                  setStatus('The language pair is ready for offline translation.');
                });
              }} />
          </View>
          {!!status && <Text accessibilityLiveRegion="polite" style={styles.note}>{status}</Text>}
          {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
          <Text style={styles.label}>Source text or transcript</Text>
          <TextInput accessibilityLabel="Source text or transcript" multiline editable={!locked}
            placeholder="Type, paste, or import text" placeholderTextColor="#a5b9cb"
            value={input} onChangeText={speechTranslation ? setInput : updateInput}
            style={[styles.input, languages[source].rtl && styles.rtl]} />
          {!!warning && <Text style={styles.note}>{warning}</Text>}
          <View style={styles.row}>
            <Choice label="Translate" disabled={locked || !input.trim() || !canTranslate}
              onPress={() => {
                void run(async () => {
                  setOutput(await translateDocument(input, source, target));
                  setStatus('');
                });
              }} />
            <Choice label="Read source aloud" disabled={locked || !input.trim() || source === 'pus'}
              onPress={() => { void run(() => play(input, source)); }} />
          </View>
          <View style={styles.row}>
            <Text style={styles.label}>Playback speed</Text>
            {[0.75, 1, 1.25].map(value => <Choice key={value} label={value === 1 ? 'Normal' : value < 1 ? 'Slow' : 'Fast'} selected={rate === value} disabled={locked} onPress={() => setRate(value)} />)}
          </View>
          <Text style={styles.label}>Translation</Text>
          <Text selectable style={[styles.output, large && styles.large, languages[target].rtl && styles.rtl]}>{output}</Text>
          <View style={styles.row}>
            <Choice label="Copy translation" disabled={locked || !output.trim()} onPress={() => {
              void run(async () => { await requireLocal().copyText(output); setStatus('Translation copied.'); });
            }} />
            <Choice label="Pin translation" disabled={locked || !input.trim() || !output.trim()} onPress={() => {
              void run(async () => { await pinTranslation(source, target, input, output); setSaved(await listTranslations()); setStatus('Translation pinned on this device.'); });
            }} />
            <Choice label={large ? 'Normal text' : 'Large text'} selected={large} disabled={!output.trim()} onPress={() => setLarge(!large)} />
            <Choice label="Read translation aloud" disabled={locked || !output.trim()}
              onPress={() => { void run(() => play(output, target)); }} />
            {playing && <Choice label="Stop playback" onPress={() => {
              playback.current = false;
              void requireLocal().stopSpeech().catch(report);
            }} />}
            <Choice label="Export text" disabled={locked || !input.trim()}
              onPress={() => {
                void run(async () => {
                  await requireLocal().exportTranscript(output ? input + '\n\n' + output : input, 'txt');
                });
              }} />
          </View>
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#101c2d' },
  content: { padding: 18, gap: 12, paddingBottom: 32 },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  title: { flex: 1, fontSize: 30, color: '#fff', fontWeight: '700' },
  label: { color: '#e3edf6', fontSize: 15, fontWeight: '600', marginBottom: 5 },
  button: { backgroundColor: '#20384f', paddingHorizontal: 12, minHeight: 44, justifyContent: 'center', borderRadius: 8 },
  selected: { backgroundColor: '#236258' },
  disabled: { opacity: 0.45 },
  buttonText: { color: '#fff', fontSize: 14, fontWeight: '600' },
  note: { color: '#c3d1e0', fontSize: 14 },
  error: { color: '#ffb9a9', fontSize: 14 },
  input: { color: '#fff', fontSize: 16, backgroundColor: '#1a3046', borderRadius: 8, minHeight: 120, padding: 12, textAlignVertical: 'top' },
  output: { color: '#f0f8ff', fontSize: 17, backgroundColor: '#1a3046', borderRadius: 8, minHeight: 60, padding: 12 },
  picker: { gap: 8, borderColor: '#38566f', borderWidth: 1, borderRadius: 8, padding: 10 },
  search: { color: '#fff', minHeight: 44, backgroundColor: '#1a3046', borderRadius: 8, padding: 10 },
  large: { fontSize: 32 },
  rtl: { writingDirection: 'rtl', textAlign: 'right' },
});
