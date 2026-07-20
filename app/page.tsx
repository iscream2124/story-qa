'use client';

import { useState, useRef, useCallback } from 'react';
import { SceneImage, ConsistencyResult, AttributeResult } from '@/lib/types';

// Resize image to max 1024px longest side, JPEG quality 0.75
function resizeImage(dataUrl: string, maxPx = 512, quality = 0.65): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const ratio = Math.min(maxPx / img.width, maxPx / img.height, 1);
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.width * ratio);
      canvas.height = Math.round(img.height * ratio);
      canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL('image/jpeg', quality));
    };
    img.src = dataUrl;
  });
}

const SEV_COLOR: Record<string, string> = {
  PASS: 'bg-green-100 text-green-700',
  CHECK: 'bg-yellow-100 text-yellow-700',
  FIX: 'bg-red-100 text-red-700',
};
const SEV_CELL: Record<string, string> = {
  PASS: 'bg-green-50 text-green-800',
  CHECK: 'bg-yellow-50 text-yellow-800',
  FIX: 'bg-red-50 text-red-800',
  '-': 'bg-gray-50 text-gray-400',
};

export default function Home() {
  const [scenes, setScenes] = useState<SceneImage[]>([]);
  const [characters, setCharacters] = useState('');
  const [storyContext, setStoryContext] = useState('');
  const [storyText, setStoryText] = useState('');
  const [analyzing, setAnalyzing] = useState(false);
  const [result, setResult] = useState<ConsistencyResult | null>(null);
  const [selectedScene, setSelectedScene] = useState<SceneImage | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [urlInput, setUrlInput] = useState('');
  const [urlLoading, setUrlLoading] = useState(false);
  const [urlError, setUrlError] = useState('');
  const [reprompts, setReprompts] = useState<Record<string, string> | null>(null);
  const [copiedScene, setCopiedScene] = useState<string | null>(null);
  const [editingScene, setEditingScene] = useState<string | null>(null);
  const [editedImages, setEditedImages] = useState<Record<string, string>>({});
  const [detecting, setDetecting] = useState(false);
  const [detectedPerScene, setDetectedPerScene] = useState<Record<string, string[]>>({});
  const [confirmedChars, setConfirmedChars] = useState<string[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const addImages = useCallback((files: File[]) => {
    const imageFiles = files.filter(f => f.type.startsWith('image/'));
    imageFiles.forEach((file, i) => {
      const reader = new FileReader();
      reader.onload = (ev) => {
        const imageData = ev.target?.result as string;
        setScenes(prev => {
          const nextNum = prev.length + 1;
          return [...prev, {
            id: `scene-${Date.now()}-${Math.random().toString(36).slice(2)}`,
            label: `SC${String(nextNum).padStart(2, '0')}`,
            imageData,
            fileName: file.name,
          }];
        });
      };
      reader.readAsDataURL(file);
    });
  }, []);

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    addImages(Array.from(e.dataTransfer.files));
  }, [addImages]);

  const handleFileInput = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) addImages(Array.from(e.target.files));
    e.target.value = '';
  }, [addImages]);

  const addFromUrl = async () => {
    const raw = urlInput.trim();
    if (!raw) return;
    setUrlLoading(true);
    setUrlError('');
    try {
      const res = await fetch('/api/fetch-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: raw }),
      });
      const data = await res.json();
      if (data.error) { setUrlError(data.error); return; }
      setScenes(prev => {
        const nextNum = prev.length + 1;
        return [...prev, {
          id: `scene-${Date.now()}-${Math.random().toString(36).slice(2)}`,
          label: `SC${String(nextNum).padStart(2, '0')}`,
          imageData: data.dataUrl,
          fileName: raw.split('/').pop()?.split('?')[0] ?? 'image',
        }];
      });
      setUrlInput('');
    } catch (err) {
      setUrlError(String(err));
    } finally {
      setUrlLoading(false);
    }
  };

  const removeScene = (id: string) => {
    setScenes(prev => {
      const next = prev.filter(s => s.id !== id);
      // Re-label sequentially
      return next.map((s, i) => ({ ...s, label: `SC${String(i + 1).padStart(2, '0')}` }));
    });
  };

  const renameScene = (id: string, label: string) => {
    setScenes(prev => prev.map(s => s.id === id ? { ...s, label } : s));
  };

  const analyze = async () => {
    if (scenes.length < 2) return;
    setAnalyzing(true);
    setResult(null);
    try {
      // Resize all images before sending to stay within API limits
      const resizedScenes = await Promise.all(
        scenes.map(async (s) => ({ ...s, imageData: await resizeImage(s.imageData, 512, 0.65) }))
      );
      const res = await fetch('/api/analyze-consistency', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          scenes: resizedScenes,
          storyText,
          characters: confirmedChars.length > 0
            ? confirmedChars
            : characters.split(',').map(c => c.trim()).filter(Boolean),
          storyContext,
        }),
      });
      const data = await res.json();
      if (data.error) throw new Error(data.error);
      setResult(data.result);
    } catch (err) {
      alert('오류: ' + String(err));
    } finally {
      setAnalyzing(false);
    }
  };

  const reset = () => {
    setScenes([]);
    setResult(null);
    setSelectedScene(null);
    setReprompts(null);
    setDetectedPerScene({});
    setConfirmedChars([]);
  };

  const detectCharacters = async () => {
    if (scenes.length === 0) return;
    setDetecting(true);
    setDetectedPerScene({});
    setConfirmedChars([]);
    try {
      const resizedScenes = await Promise.all(
        scenes.map(async (s) => ({ label: s.label, imageData: await resizeImage(s.imageData, 512, 0.65) }))
      );
      const results = await Promise.all(
        resizedScenes.map(s =>
          fetch('/api/detect-characters', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ sceneLabel: s.label, imageData: s.imageData }),
          }).then(r => r.json())
        )
      );
      const perScene: Record<string, string[]> = {};
      const seen = new Map<string, string>(); // normalized -> original
      results.forEach(r => {
        if (r.characters && Array.isArray(r.characters)) {
          perScene[r.sceneLabel] = r.characters;
          r.characters.forEach((c: string) => {
            const key = c.replace(/^(갈색|흰|검정|분홍|회색|노란|빨간|파란)\s/, '').trim();
            if (!seen.has(key)) seen.set(key, c);
          });
        }
      });
      setDetectedPerScene(perScene);
      setConfirmedChars(Array.from(seen.values()));
    } catch (err) {
      alert('탐지 오류: ' + String(err));
    } finally {
      setDetecting(false);
    }
  };

  const generateReprompts = () => {
    if (!result) return;
    // Group issues by flagged scene
    const sceneIssues: Record<string, { character: string; attribute: string; detail: string; severity: string }[]> = {};
    result.characters.forEach(char => {
      char.attributes.forEach(attr => {
        if (attr.severity !== 'PASS') {
          attr.flaggedScenes.forEach(scene => {
            if (!sceneIssues[scene]) sceneIssues[scene] = [];
            sceneIssues[scene].push({ character: char.name, attribute: attr.attribute, detail: attr.detail, severity: attr.severity });
          });
        }
      });
    });
    result.generalIssues.forEach(issue => {
      if (!sceneIssues[issue.scene]) sceneIssues[issue.scene] = [];
      sceneIssues[issue.scene].push({ character: '', attribute: issue.attribute, detail: issue.detail, severity: issue.severity });
    });

    const prompts: Record<string, string> = {};
    Object.entries(sceneIssues).forEach(([scene, issues]) => {
      const lines: string[] = [`[${scene} 재생성 프롬프트]`, ''];
      lines.push('▶ 수정 필요:');
      issues.forEach(issue => {
        const subject = issue.character ? `${issue.character} · ${issue.attribute}` : issue.attribute;
        lines.push(`- [${issue.severity}] ${subject}: ${issue.detail}`);
      });
      // Reference values from passing scenes
      const refLines: string[] = [];
      result.characters.forEach(char => {
        char.attributes.forEach(attr => {
          const passingScene = scenes.find(s => !attr.flaggedScenes.includes(s.label) && attr.values[s.label] && attr.values[s.label] !== '없음');
          if (passingScene) {
            refLines.push(`- ${char.name} · ${attr.attribute}: "${attr.values[passingScene.label]}" (${passingScene.label} 기준 유지)`);
          }
        });
      });
      if (refLines.length > 0) {
        lines.push('');
        lines.push('▶ 유지할 캐릭터 속성:');
        refLines.forEach(l => lines.push(l));
      }
      prompts[scene] = lines.join('\n');
    });
    setReprompts(Object.keys(prompts).length > 0 ? prompts : {});
  };

  const copyToClipboard = (scene: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedScene(scene);
    setTimeout(() => setCopiedScene(null), 2000);
  };

  const autoEditScene = async (sceneLabel: string, prompt: string) => {
    const scene = scenes.find(s => s.label === sceneLabel);
    if (!scene) return;
    setEditingScene(sceneLabel);
    try {
      const res = await fetch('/api/edit-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ imageData: scene.imageData, prompt }),
      });
      const data = await res.json();
      if (data.error) throw new Error(data.error);
      setEditedImages(prev => ({ ...prev, [sceneLabel]: data.dataUrl }));
    } catch (err) {
      alert('수정 실패: ' + String(err));
    } finally {
      setEditingScene(null);
    }
  };

  const applyEdit = (sceneLabel: string) => {
    const newImg = editedImages[sceneLabel];
    if (!newImg) return;
    setScenes(prev => prev.map(s => s.label === sceneLabel ? { ...s, imageData: newImg } : s));
    setEditedImages(prev => { const n = { ...prev }; delete n[sceneLabel]; return n; });
    setResult(null);
    setReprompts(null);
  };

  // Collect all scene labels that appear in the result
  const sceneLabels = scenes.map(s => s.label);

  // All attributes across all characters for matrix
  type MatrixRow = { character: string; attr: AttributeResult };
  const matrixRows: MatrixRow[] = result?.characters.flatMap(c =>
    c.attributes.map(a => ({ character: c.name, attr: a }))
  ) ?? [];

  return (
    <div className="min-h-screen bg-gray-50 font-sans">
      {/* Header */}
      <header className="bg-white border-b border-gray-200 px-6 py-4 flex items-center gap-4">
        <h1 className="text-base font-semibold text-gray-900">Cross-Panel Consistency Analyzer</h1>
        {scenes.length > 0 && (
          <span className="text-xs text-gray-400">{scenes.length}장면 로드됨</span>
        )}
        {result && (
          <span className={`text-xs font-semibold px-2 py-0.5 rounded ${result.summary.fixCount > 0 ? 'bg-red-100 text-red-700' : result.summary.checkCount > 0 ? 'bg-yellow-100 text-yellow-700' : 'bg-green-100 text-green-700'}`}>
            FIX {result.summary.fixCount} · CHECK {result.summary.checkCount}
          </span>
        )}
        {scenes.length > 0 && (
          <button onClick={reset} className="ml-auto text-xs text-gray-400 hover:text-red-500 border border-gray-200 px-2 py-1 rounded">
            초기화
          </button>
        )}
      </header>

      <div className="max-w-6xl mx-auto px-6 py-6 space-y-6">
        {/* Upload Zone */}
        <div>
          <div
            onDrop={handleDrop}
            onDragOver={e => { e.preventDefault(); setDragOver(true); }}
            onDragLeave={() => setDragOver(false)}
            onClick={() => fileInputRef.current?.click()}
            className={`border-2 border-dashed rounded-xl p-8 text-center cursor-pointer transition-colors ${dragOver ? 'border-blue-400 bg-blue-50' : 'border-gray-300 hover:border-gray-400 hover:bg-gray-50'}`}
          >
            <p className="text-sm text-gray-500">장면 이미지를 여기 드래그하거나 클릭해서 업로드</p>
            <p className="text-xs text-gray-400 mt-1">여러 파일 동시 선택 가능 · 순서대로 SC01, SC02... 자동 명명</p>
          </div>
          <input ref={fileInputRef} type="file" multiple accept="image/*" className="hidden" onChange={handleFileInput} />
          {/* URL Input */}
          <div className="flex gap-2 mt-2">
            <input
              className="flex-1 border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              placeholder="Google Drive URL 또는 이미지 URL 붙여넣기"
              value={urlInput}
              onChange={e => setUrlInput(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && addFromUrl()}
            />
            <button
              onClick={addFromUrl}
              disabled={urlLoading || !urlInput.trim()}
              className="bg-blue-600 hover:bg-blue-700 disabled:bg-gray-300 text-white text-sm font-medium px-4 py-2 rounded-lg"
            >
              {urlLoading ? '가져오는 중...' : '추가'}
            </button>
          </div>
          {urlError && <p className="text-xs text-red-500 mt-1">{urlError}</p>}
        </div>

        {/* Scene Grid */}
        {scenes.length > 0 && (
          <div>
            <div className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-3">업로드된 장면</div>
            <div className="flex flex-wrap gap-3">
              {scenes.map((scene) => (
                <div key={scene.id} className="relative group w-36">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={scene.imageData}
                    alt={scene.label}
                    className="w-36 h-36 object-cover rounded-lg border border-gray-200 cursor-pointer hover:ring-2 hover:ring-blue-400"
                    onClick={() => setSelectedScene(scene)}
                  />
                  <button
                    onClick={() => removeScene(scene.id)}
                    className="absolute top-1 right-1 w-5 h-5 bg-black/60 text-white rounded-full text-xs hidden group-hover:flex items-center justify-center"
                  >×</button>
                  <input
                    className="mt-1 w-full text-xs text-center border border-gray-200 rounded px-1 py-0.5 focus:outline-none focus:ring-1 focus:ring-blue-400"
                    value={scene.label}
                    onChange={e => renameScene(scene.id, e.target.value)}
                  />
                  <input
                    className="mt-0.5 w-full text-xs border border-gray-100 rounded px-1 py-0.5 focus:outline-none focus:ring-1 focus:ring-blue-300 text-gray-500 placeholder-gray-300"
                    placeholder="이 장면 설명"
                    value={scene.sceneDesc ?? ''}
                    onChange={e => setScenes(prev => prev.map(s => s.id === scene.id ? { ...s, sceneDesc: e.target.value } : s))}
                  />
                </div>
              ))}
              <button
                onClick={() => fileInputRef.current?.click()}
                className="w-28 h-28 border-2 border-dashed border-gray-200 rounded-lg hover:border-blue-400 flex items-center justify-center text-2xl text-gray-300 hover:text-blue-400"
              >+</button>
            </div>
          </div>
        )}

        {/* Config */}
        {scenes.length >= 2 && (
          <div className="bg-white rounded-xl border border-gray-200 p-5 space-y-4">
            {/* Stage 1: Character Detection */}
            <div className="border border-blue-100 rounded-xl p-4 bg-blue-50/50 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-xs font-bold text-blue-700">1단계 — 캐릭터 자동 탐지</div>
                  <div className="text-xs text-blue-500 mt-0.5">장면별로 캐릭터를 먼저 탐지한 뒤 2단계 분석 실행 (권장)</div>
                </div>
                <button
                  onClick={detectCharacters}
                  disabled={detecting}
                  className="bg-blue-600 hover:bg-blue-700 disabled:bg-gray-300 text-white text-xs font-semibold px-4 py-2 rounded-lg whitespace-nowrap"
                >
                  {detecting ? `탐지 중... (${scenes.length}장면 병렬처리)` : '캐릭터 탐지 실행'}
                </button>
              </div>

              {/* Per-scene breakdown */}
              {Object.keys(detectedPerScene).length > 0 && (
                <div className="space-y-1.5">
                  {Object.entries(detectedPerScene).map(([label, chars]) => (
                    <div key={label} className="flex items-start gap-2">
                      <span className="text-xs font-bold text-gray-500 w-10 shrink-0 pt-0.5">{label}</span>
                      <div className="flex flex-wrap gap-1">
                        {chars.length > 0
                          ? chars.map((c, ci) => (
                              <span key={`${c}-${ci}`} className="text-xs bg-white border border-blue-200 text-blue-700 px-2 py-0.5 rounded-full">{c}</span>
                            ))
                          : <span className="text-xs text-gray-400">탐지된 캐릭터 없음</span>
                        }
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Confirmed chars (editable chips) */}
              {confirmedChars.length > 0 && (
                <div>
                  <div className="text-xs font-semibold text-gray-600 mb-1.5">분석 대상 캐릭터 <span className="font-normal text-gray-400">(클릭하면 제외)</span></div>
                  <div className="flex flex-wrap gap-1.5">
                    {confirmedChars.map(c => (
                      <button
                        key={c}
                        onClick={() => setConfirmedChars(prev => prev.filter(x => x !== c))}
                        className="text-xs bg-blue-600 text-white px-2.5 py-1 rounded-full hover:bg-red-500 transition-colors"
                      >
                        {c} ×
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Story text */}
            <div>
              <label className="text-xs font-semibold text-gray-500 block mb-1">스토리 원문 (선택사항 — 있으면 장면-스토리 일치 검수까지 함)</label>
              <textarea
                className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 resize-none"
                placeholder="동화 원문을 여기 붙여넣기 하세요. 각 장면이 스토리 내용과 맞는지 검수합니다."
                rows={5}
                value={storyText}
                onChange={e => setStoryText(e.target.value)}
              />
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="text-xs font-semibold text-gray-500 block mb-1">
                  캐릭터 직접 입력 <span className="font-normal">(1단계 탐지를 쓰면 생략 가능)</span>
                </label>
                <input
                  className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  placeholder="예: 닭, 고양이, 돼지"
                  value={characters}
                  onChange={e => setCharacters(e.target.value)}
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-gray-500 block mb-1">스토리 맥락 (선택사항)</label>
                <input
                  className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  placeholder="예: 토끼와 거북이의 달리기 경주"
                  value={storyContext}
                  onChange={e => setStoryContext(e.target.value)}
                />
              </div>
            </div>

            {/* Stage 2: Consistency Analysis */}
            <div className="border-t border-gray-100 pt-4">
              <div className="text-xs text-gray-400 mb-2">
                2단계 — 일관성 분석
                {confirmedChars.length > 0 && (
                  <span className="ml-2 text-blue-600 font-semibold">({confirmedChars.length}개 캐릭터 확정됨)</span>
                )}
              </div>
              <button
                onClick={analyze}
                disabled={analyzing}
                className="w-full bg-blue-600 hover:bg-blue-700 disabled:bg-gray-300 text-white font-semibold py-3 rounded-xl text-sm transition-colors"
              >
                {analyzing
                  ? `${scenes.length}개 장면 분석 중... (30초~1분 소요)`
                  : confirmedChars.length > 0
                    ? `${scenes.length}개 장면 분석 (캐릭터 ${confirmedChars.length}개 기준)`
                    : `${scenes.length}개 장면 Cross-Panel 분석 실행`}
              </button>
            </div>
          </div>
        )}

        {/* Results */}
        {result && (
          <div className="space-y-6">
            {/* Summary */}
            <div className="grid grid-cols-3 gap-4">
              <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-center">
                <div className="text-2xl font-bold text-red-600">{result.summary.fixCount}</div>
                <div className="text-xs text-red-500 mt-0.5">FIX 필요</div>
              </div>
              <div className="bg-yellow-50 border border-yellow-200 rounded-xl p-4 text-center">
                <div className="text-2xl font-bold text-yellow-600">{result.summary.checkCount}</div>
                <div className="text-xs text-yellow-500 mt-0.5">CHECK 필요</div>
              </div>
              <div className="bg-green-50 border border-green-200 rounded-xl p-4 text-center">
                <div className="text-2xl font-bold text-green-600">
                  {matrixRows.filter(r => r.attr.severity === 'PASS').length}
                </div>
                <div className="text-xs text-green-500 mt-0.5">PASS</div>
              </div>
            </div>

            {/* Consistency Matrix */}
            <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
              <div className="px-5 py-3 border-b border-gray-100">
                <h2 className="text-sm font-semibold text-gray-900">일관성 매트릭스</h2>
                <p className="text-xs text-gray-400 mt-0.5">행 = 캐릭터 속성 · 열 = 장면</p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-gray-100 bg-gray-50">
                      <th className="text-left px-4 py-2 font-semibold text-gray-500 w-32 sticky left-0 bg-gray-50">캐릭터</th>
                      <th className="text-left px-3 py-2 font-semibold text-gray-500 w-36">속성</th>
                      <th className="px-2 py-2 font-semibold text-gray-400 w-16">판정</th>
                      {scenes.map(s => (
                        <th key={s.id} className="px-2 py-2 font-semibold text-gray-500 min-w-20 text-center">
                          {s.label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {matrixRows.map((row, i) => {
                      const { character, attr } = row;
                      const prevChar = i > 0 ? matrixRows[i - 1].character : null;
                      const isNewChar = character !== prevChar;
                      return (
                        <tr key={i} className={`border-b border-gray-50 ${isNewChar && i > 0 ? 'border-t-2 border-t-gray-200' : ''}`}>
                          <td className="px-4 py-2 font-medium text-gray-700 sticky left-0 bg-white">
                            {isNewChar ? character : ''}
                          </td>
                          <td className="px-3 py-2 text-gray-600">{attr.attribute}</td>
                          <td className="px-2 py-2 text-center">
                            <span className={`px-1.5 py-0.5 rounded font-semibold ${SEV_COLOR[attr.severity]}`}>
                              {attr.severity}
                            </span>
                          </td>
                          {sceneLabels.map(label => {
                            const val = attr.values[label];
                            const isFlagged = attr.flaggedScenes.includes(label);
                            return (
                              <td
                                key={label}
                                className={`px-2 py-2 text-center rounded cursor-pointer hover:opacity-80 ${val && val !== '없음' ? (isFlagged ? SEV_CELL[attr.severity] : SEV_CELL['PASS']) : SEV_CELL['-']}`}
                                title={val}
                                onClick={() => {
                                  const s = scenes.find(sc => sc.label === label);
                                  if (s) setSelectedScene(s);
                                }}
                              >
                                {val && val !== '없음'
                                  ? (val.length > 8 ? val.slice(0, 8) + '…' : val)
                                  : '—'}
                              </td>
                            );
                          })}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Issue List */}
            {(result.summary.fixCount + result.summary.checkCount > 0) && (
              <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
                <div className="px-5 py-3 border-b border-gray-100">
                  <h2 className="text-sm font-semibold text-gray-900">발견된 이슈</h2>
                </div>
                <div className="divide-y divide-gray-50">
                  {/* Character attribute issues */}
                  {matrixRows
                    .filter(r => r.attr.severity !== 'PASS')
                    .sort((a, b) => (a.attr.severity === 'FIX' ? -1 : 1) - (b.attr.severity === 'FIX' ? -1 : 1))
                    .map((row, i) => (
                      <div key={i} className="px-5 py-3 flex gap-3 items-start">
                        <span className={`text-xs font-bold px-2 py-0.5 rounded shrink-0 mt-0.5 ${SEV_COLOR[row.attr.severity]}`}>
                          {row.attr.severity}
                        </span>
                        <div className="flex-1">
                          <div className="text-xs font-semibold text-gray-700 mb-0.5">
                            {row.character} · {row.attr.attribute}
                            <span className="ml-2 font-normal text-gray-400">
                              ({row.attr.flaggedScenes.join(', ')})
                            </span>
                          </div>
                          <p className="text-xs text-gray-600 leading-relaxed">{row.attr.detail}</p>
                        </div>
                        <div className="flex gap-1 shrink-0">
                          {row.attr.flaggedScenes.map(label => {
                            const s = scenes.find(sc => sc.label === label);
                            return s ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                key={label}
                                src={s.imageData}
                                alt={label}
                                className="w-12 h-12 object-cover rounded cursor-pointer hover:ring-2 hover:ring-blue-400"
                                onClick={() => setSelectedScene(s)}
                              />
                            ) : null;
                          })}
                        </div>
                      </div>
                    ))}
                  {/* General issues */}
                  {result.generalIssues.map((issue, i) => (
                    <div key={`gen-${i}`} className="px-5 py-3 flex gap-3 items-start">
                      <span className={`text-xs font-bold px-2 py-0.5 rounded shrink-0 mt-0.5 ${SEV_COLOR[issue.severity]}`}>
                        {issue.severity}
                      </span>
                      <div className="flex-1">
                        <div className="text-xs font-semibold text-gray-700 mb-0.5">
                          {issue.scene} · {issue.attribute}
                        </div>
                        <p className="text-xs text-gray-600 leading-relaxed">{issue.detail}</p>
                      </div>
                      {(() => {
                        const s = scenes.find(sc => sc.label === issue.scene);
                        return s ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={s.imageData}
                            alt={issue.scene}
                            className="w-12 h-12 object-cover rounded cursor-pointer hover:ring-2 hover:ring-blue-400 shrink-0"
                            onClick={() => setSelectedScene(s)}
                          />
                        ) : null;
                      })()}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Reprompt Generator */}
            {(result.summary.fixCount + result.summary.checkCount > 0) && (
              <div>
                <button
                  onClick={generateReprompts}
                  className="w-full bg-purple-600 hover:bg-purple-700 text-white font-semibold py-3 rounded-xl text-sm transition-colors"
                >
                  재생성 프롬프트 만들기 (ChatGPT Image 2 용)
                </button>
              </div>
            )}

            {reprompts && (
              <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
                <div className="px-5 py-3 border-b border-gray-100">
                  <h2 className="text-sm font-semibold text-gray-900">재생성 프롬프트</h2>
                  <p className="text-xs text-gray-400 mt-0.5">각 장면별 수정 지시 — 복사해서 ChatGPT Image 2에 붙여넣기</p>
                </div>
                {Object.keys(reprompts).length === 0 ? (
                  <p className="px-5 py-4 text-sm text-gray-500">재생성이 필요한 장면 없음</p>
                ) : (
                  <div className="divide-y divide-gray-100">
                    {Object.entries(reprompts).map(([scene, prompt]) => (
                      <div key={scene} className="px-5 py-4">
                        <div className="flex items-center justify-between mb-2">
                          <span className="text-xs font-bold text-gray-700">{scene}</span>
                          <div className="flex gap-2">
                            <button
                              onClick={() => copyToClipboard(scene, prompt)}
                              className="text-xs text-blue-600 hover:text-blue-800 font-medium"
                            >
                              {copiedScene === scene ? '✓ 복사됨' : '복사'}
                            </button>
                            <button
                              onClick={() => autoEditScene(scene, prompt)}
                              disabled={editingScene === scene}
                              className="text-xs bg-purple-600 hover:bg-purple-700 disabled:bg-gray-300 text-white font-medium px-3 py-1 rounded-lg"
                            >
                              {editingScene === scene ? '수정 중...' : '자동 수정'}
                            </button>
                          </div>
                        </div>
                        <pre className="text-xs text-gray-700 bg-gray-50 rounded-lg p-3 whitespace-pre-wrap leading-relaxed font-mono">
                          {prompt}
                        </pre>
                        {editedImages[scene] && (
                          <div className="mt-3 flex gap-3 items-start">
                            <div>
                              <p className="text-xs text-gray-400 mb-1">원본</p>
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img src={scenes.find(s => s.label === scene)?.imageData} alt="원본" className="w-32 h-32 object-cover rounded-lg border border-gray-200" />
                            </div>
                            <div>
                              <p className="text-xs text-gray-400 mb-1">수정본</p>
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img src={editedImages[scene]} alt="수정본" className="w-32 h-32 object-cover rounded-lg border border-purple-300" />
                            </div>
                            <div className="flex flex-col gap-2 mt-5">
                              <button
                                onClick={() => applyEdit(scene)}
                                className="text-xs bg-green-600 hover:bg-green-700 text-white font-medium px-3 py-1.5 rounded-lg"
                              >
                                적용
                              </button>
                              <button
                                onClick={() => setEditedImages(prev => { const n = { ...prev }; delete n[scene]; return n; })}
                                className="text-xs text-gray-400 hover:text-gray-600 font-medium px-3 py-1.5"
                              >
                                취소
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Lightbox */}
      {selectedScene && (
        <div
          className="fixed inset-0 bg-black/70 flex items-center justify-center z-50 p-8"
          onClick={() => setSelectedScene(null)}
        >
          <div className="relative max-w-3xl w-full" onClick={e => e.stopPropagation()}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={selectedScene.imageData}
              alt={selectedScene.label}
              className="w-full rounded-xl"
            />
            <div className="absolute top-3 left-3 bg-black/60 text-white text-sm font-semibold px-3 py-1 rounded-lg">
              {selectedScene.label}
            </div>
            <button
              className="absolute top-3 right-3 bg-black/60 text-white w-8 h-8 rounded-full flex items-center justify-center hover:bg-black/80"
              onClick={() => setSelectedScene(null)}
            >×</button>
          </div>
        </div>
      )}
    </div>
  );
}
