import React, { useState } from 'react';
import {
  Check,
  Download,
  FileSpreadsheet,
  Plus,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  downloadAnswerKeyTemplateXlsx,
  formatAnswerKeySummary,
  parseAnswerKeyFile,
  parseAnswerKeyText,
} from '../core/excel';
import {
  createEmptyAnswerKey,
  type AnswerKey,
  type Choice,
  type Exam,
  type SubItemKey,
  type TrueFalse,
} from '../types/models';

interface AnswerKeyEditorProps {
  exam: Exam;
  onUpdateKeys: (keys: Record<string, AnswerKey>) => Promise<void>;
  onClose: () => void;
}

const CHOICES: Choice[] = ['A', 'B', 'C', 'D'];
const SUB_KEYS: SubItemKey[] = ['a', 'b', 'c', 'd'];

export const AnswerKeyEditor: React.FC<AnswerKeyEditorProps> = ({
  exam,
  onUpdateKeys,
  onClose,
}) => {
  const codes = Object.keys(exam.answerKeys).sort();
  const [selectedCode, setSelectedCode] = useState<string>(codes[0] || '');
  const [newCodeInput, setNewCodeInput] = useState('');
  const [showImportModal, setShowImportModal] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [importPreview, setImportPreview] = useState<AnswerKey[] | null>(null);
  const [importError, setImportError] = useState('');

  const activeKey: AnswerKey | null =
    selectedCode && exam.answerKeys[selectedCode]
      ? exam.answerKeys[selectedCode]
      : null;

  const handleAddCode = async () => {
    const clean = newCodeInput.trim();
    if (!clean) return;
    if (exam.answerKeys[clean]) {
      setSelectedCode(clean);
      setNewCodeInput('');
      return;
    }
    const next = {
      ...exam.answerKeys,
      [clean]: createEmptyAnswerKey(clean, exam.part1Count, exam.part2Count),
    };
    await onUpdateKeys(next);
    setSelectedCode(clean);
    setNewCodeInput('');
  };

  const handleDeleteCode = async (code: string) => {
    const next = { ...exam.answerKeys };
    delete next[code];
    await onUpdateKeys(next);
    const remaining = Object.keys(next).sort();
    setSelectedCode(remaining[0] || '');
  };

  const handleSetPart1 = async (qIdx: number, choice: Choice) => {
    if (!activeKey) return;
    const nextP1 = [...activeKey.part1];
    while (nextP1.length < exam.part1Count) nextP1.push(null);
    nextP1[qIdx] = nextP1[qIdx] === choice ? null : choice;
    await onUpdateKeys({
      ...exam.answerKeys,
      [activeKey.code]: { ...activeKey, part1: nextP1 },
    });
  };

  const handleSetPart2 = async (qIdx: number, subKey: SubItemKey, val: TrueFalse) => {
    if (!activeKey) return;
    const nextP2 = activeKey.part2.map((q) => ({ ...q }));
    while (nextP2.length < exam.part2Count) {
      nextP2.push({ a: null, b: null, c: null, d: null });
    }
    const cur = nextP2[qIdx][subKey];
    nextP2[qIdx] = { ...nextP2[qIdx], [subKey]: cur === val ? null : val };
    await onUpdateKeys({
      ...exam.answerKeys,
      [activeKey.code]: { ...activeKey, part2: nextP2 },
    });
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setImportError('');
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const buf = await file.arrayBuffer();
      const parsed = parseAnswerKeyFile(buf, exam.part1Count, exam.part2Count);
      if (parsed.length === 0) {
        setImportError(
          'Không đọc được mã đề nào từ file. Hãy kiểm tra lại cột Câu và hàng tiêu đề Mã đề.',
        );
        setImportPreview(null);
      } else {
        setImportPreview(parsed);
      }
    } catch {
      setImportError('Lỗi đọc file Excel/CSV. Vui lòng kiểm tra định dạng.');
    }
    e.target.value = '';
  };

  const handleParseText = () => {
    setImportError('');
    const parsed = parseAnswerKeyText(pasteText, exam.part1Count, exam.part2Count);
    if (parsed.length === 0) {
      setImportError('Không tìm thấy đáp án hợp lệ trong đoạn văn bản đã dán.');
      setImportPreview(null);
    } else {
      setImportPreview(parsed);
    }
  };

  const handleConfirmImport = async () => {
    if (!importPreview) return;
    const next = { ...exam.answerKeys };
    for (const k of importPreview) {
      next[k.code] = k;
    }
    await onUpdateKeys(next);
    setSelectedCode(importPreview[0].code);
    setShowImportModal(false);
    setImportPreview(null);
    setPasteText('');
  };

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-slate-50">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-slate-200 bg-white px-4 py-3 pt-safe">
        <div className="min-w-0">
          <h2 className="truncate text-base font-bold text-slate-900">
            Đáp án: {exam.name}
          </h2>
          <p className="text-xs text-slate-500">
            Phần I: {exam.part1Count} câu • Phần II: {exam.part2Count} câu
          </p>
        </div>
        <button
          onClick={onClose}
          className="flex h-10 items-center gap-1 rounded-xl bg-slate-900 px-3.5 text-sm font-semibold text-white"
        >
          <Check className="h-4 w-4" /> Xong
        </button>
      </div>

      {/* Code selector & Add / Import bar */}
      <div className="space-y-2 border-b border-slate-200 bg-white px-4 py-3">
        <div className="flex gap-2">
          <input
            type="text"
            inputMode="numeric"
            placeholder="Nhập mã đề (VD: 0284)"
            value={newCodeInput}
            onChange={(e) => setNewCodeInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleAddCode();
            }}
            className="min-w-0 flex-1 rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm font-medium focus:border-emerald-500 focus:bg-white focus:outline-none"
          />
          <button
            onClick={handleAddCode}
            className="flex items-center gap-1 rounded-xl bg-emerald-600 px-3.5 py-2 text-sm font-semibold text-white active:bg-emerald-700"
          >
            <Plus className="h-4 w-4" /> Thêm mã
          </button>
          <button
            onClick={() => setShowImportModal(true)}
            className="flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 active:bg-slate-100"
          >
            <FileSpreadsheet className="h-4 w-4 text-emerald-600" /> Import
          </button>
        </div>

        {codes.length > 0 && (
          <div className="flex gap-2 overflow-x-auto pb-1">
            {codes.map((code) => (
              <div
                key={code}
                className={`flex shrink-0 items-center gap-1.5 rounded-xl border px-3 py-1.5 text-sm font-semibold ${
                  selectedCode === code
                    ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                    : 'border-slate-200 bg-slate-50 text-slate-700'
                }`}
              >
                <button onClick={() => setSelectedCode(code)} className="px-1">
                  Mã {code}
                </button>
                <button
                  onClick={() => handleDeleteCode(code)}
                  className="rounded p-0.5 text-slate-400 hover:text-rose-600"
                  title="Xóa mã đề"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Main Tap Grid */}
      <div className="flex-1 overflow-y-auto px-4 py-4 pb-10">
        {!activeKey ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
            <p className="text-sm font-medium text-slate-700">
              Chưa có mã đề nào trong bài thi này.
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Nhập mã đề ở trên (VD: 0284) để chạm chọn đáp án, hoặc bấm nút{' '}
              <strong>Import</strong> để nạp hàng loạt từ Excel / văn bản.
            </p>
          </div>
        ) : (
          <div className="mx-auto max-w-xl space-y-6">
            <div className="flex items-center justify-between rounded-xl bg-emerald-50 px-3.5 py-2 text-xs font-medium text-emerald-800">
              <span>Đang sửa Mã đề {activeKey.code}</span>
              <span>{formatAnswerKeySummary(activeKey, exam)}</span>
            </div>

            {/* Part I */}
            <section className="space-y-2">
              <h3 className="text-sm font-bold uppercase tracking-wide text-slate-700">
                Phần I — Trắc nghiệm (A, B, C, D)
              </h3>
              <div className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white">
                {Array.from({ length: exam.part1Count }, (_, idx) => {
                  const current = activeKey.part1[idx] ?? null;
                  return (
                    <div
                      key={idx}
                      className="flex items-center justify-between px-3.5 py-2"
                    >
                      <span className="w-12 text-sm font-bold text-slate-700">
                        Câu {idx + 1}
                      </span>
                      <div className="grid grid-cols-4 gap-2">
                        {CHOICES.map((c) => {
                          const isSelected = current === c;
                          return (
                            <button
                              key={c}
                              onClick={() => handleSetPart1(idx, c)}
                              className={`h-10 w-12 rounded-xl text-sm font-bold transition ${
                                isSelected
                                  ? 'bg-emerald-600 text-white shadow-sm'
                                  : 'border border-slate-200 bg-slate-50 text-slate-700 active:bg-slate-200'
                              }`}
                            >
                              {c}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Part II */}
            {exam.part2Count > 0 && (
              <section className="space-y-2">
                <h3 className="text-sm font-bold uppercase tracking-wide text-slate-700">
                  Phần II — Đúng / Sai
                </h3>
                <div className="space-y-3">
                  {Array.from({ length: exam.part2Count }, (_, qIdx) => {
                    const q = activeKey.part2[qIdx] ?? {
                      a: null,
                      b: null,
                      c: null,
                      d: null,
                    };
                    return (
                      <div
                        key={qIdx}
                        className="rounded-2xl border border-slate-200 bg-white p-3.5"
                      >
                        <div className="mb-2 text-sm font-bold text-slate-800">
                          Câu {qIdx + 1}
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          {SUB_KEYS.map((sk) => (
                            <div
                              key={sk}
                              className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50 px-2.5 py-1.5"
                            >
                              <span className="text-sm font-bold text-slate-700">
                                {sk})
                              </span>
                              <div className="flex gap-1.5">
                                {(['Đ', 'S'] as TrueFalse[]).map((tf) => {
                                  const active = q[sk] === tf;
                                  return (
                                    <button
                                      key={tf}
                                      onClick={() => handleSetPart2(qIdx, sk, tf)}
                                      className={`h-9 w-10 rounded-lg text-sm font-bold ${
                                        active
                                          ? tf === 'Đ'
                                            ? 'bg-emerald-600 text-white'
                                            : 'bg-rose-600 text-white'
                                          : 'border border-slate-200 bg-white text-slate-700'
                                      }`}
                                    >
                                      {tf}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}
          </div>
        )}
      </div>

      {/* Import Modal */}
      {showImportModal && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 sm:items-center">
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-white p-5 pb-safe sm:rounded-3xl">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                Import đáp án nhiều mã đề
              </h3>
              <button
                onClick={() => {
                  setShowImportModal(false);
                  setImportPreview(null);
                  setImportError('');
                }}
                className="rounded-full p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-4">
              <div className="flex flex-wrap gap-2">
                <label className="flex flex-1 cursor-pointer items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white active:bg-emerald-700">
                  <Upload className="h-4 w-4" />
                  Chọn file Excel / CSV
                  <input
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    onChange={handleImportFile}
                    className="hidden"
                  />
                </label>
                <button
                  onClick={() =>
                    downloadAnswerKeyTemplateXlsx(exam.part1Count, exam.part2Count)
                  }
                  className="flex items-center gap-1.5 rounded-xl border border-slate-300 px-3 py-2.5 text-xs font-semibold text-slate-700"
                >
                  <Download className="h-4 w-4" /> Tải file mẫu
                </button>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  Hoặc dán bảng từ Excel / văn bản (cột cách nhau bởi Tab hoặc dấu phẩy):
                </label>
                <textarea
                  rows={5}
                  value={pasteText}
                  onChange={(e) => setPasteText(e.target.value)}
                  placeholder={`Câu\t0284\t0285\n1\tA\tB\n2\tC\tD\nII.1a\tĐ\tS\nII.1b\tS\tĐ`}
                  className="w-full rounded-xl border border-slate-300 p-2.5 font-mono text-xs focus:border-emerald-500 focus:outline-none"
                />
                <button
                  onClick={handleParseText}
                  className="mt-2 w-full rounded-xl bg-slate-800 py-2 text-xs font-semibold text-white"
                >
                  Đọc đoạn văn bản đã dán
                </button>
              </div>

              {importError && (
                <div className="rounded-xl bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
                  {importError}
                </div>
              )}

              {importPreview && (
                <div className="space-y-2 rounded-2xl border border-emerald-200 bg-emerald-50 p-3">
                  <div className="text-xs font-bold text-emerald-900">
                    Đã nhận diện {importPreview.length} mã đề:
                  </div>
                  <div className="max-h-40 space-y-1.5 overflow-y-auto">
                    {importPreview.map((k) => (
                      <div
                        key={k.code}
                        className="flex items-center justify-between rounded-xl bg-white px-3 py-2 text-xs"
                      >
                        <span className="font-bold text-slate-800">
                          Mã {k.code}
                        </span>
                        <span className="text-slate-600">
                          {formatAnswerKeySummary(k, exam)}
                        </span>
                      </div>
                    ))}
                  </div>
                  <button
                    onClick={handleConfirmImport}
                    className="w-full rounded-xl bg-emerald-600 py-2.5 text-sm font-bold text-white"
                  >
                    Xác nhận lưu {importPreview.length} mã đề
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
