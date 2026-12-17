import React, { useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  Edit3,
  KeyRound,
  Plus,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type {
  ClassRoom,
  Exam,
  Part2ScoringMode,
} from '../types/models';
import { AnswerKeyEditor } from './AnswerKeyEditor';

interface ExamsTabProps {
  exams: Exam[];
  classes: ClassRoom[];
  activeExamId?: string;
  onSelectActiveExam: (id: string) => Promise<void>;
  onSaveExam: (exam: Exam) => Promise<void>;
  onDeleteExam: (id: string) => Promise<void>;
}

const DEFAULT_WEIGHTS: [number, number, number, number, number] = [
  0, 0.1, 0.25, 0.5, 1.0,
];

export const ExamsTab: React.FC<ExamsTabProps> = ({
  exams,
  classes,
  activeExamId,
  onSelectActiveExam,
  onSaveExam,
  onDeleteExam,
}) => {
  const [editingExam, setEditingExam] = useState<Exam | null>(null);
  const [isNewExam, setIsNewExam] = useState(false);
  const [keyEditorExamId, setKeyEditorExamId] = useState<string | null>(null);

  const openCreateModal = () => {
    const now = Date.now();
    setIsNewExam(true);
    setEditingExam({
      id: `exam_${now}`,
      name: '',
      subject: '',
      createdAt: now,
      updatedAt: now,
      part1Count: 24,
      part1PointsPerQuestion: 0.25,
      part2Count: 4,
      part2ScoringMode: 'moet',
      part2Weights: [...DEFAULT_WEIGHTS],
      part2PointsPerSubItem: 0.25,
      decimalPlaces: 2,
      classId: classes[0]?.id,
      answerKeys: {},
    });
  };

  const createSampleExam = async () => {
    const now = Date.now();
    const sampleExam: Exam = {
      id: `exam_${now}`,
      name: 'Cuối HK1 - Tin học 10 (Mẫu)',
      subject: 'Tin học 10',
      createdAt: now,
      updatedAt: now,
      part1Count: 24,
      part1PointsPerQuestion: 0.25,
      part2Count: 4,
      part2ScoringMode: 'moet',
      part2Weights: [0, 0.1, 0.25, 0.5, 1.0],
      part2PointsPerSubItem: 0.25,
      decimalPlaces: 2,
      classId: classes[0]?.id,
      answerKeys: {
        '0284': {
          code: '0284',
          part1: [
            'A', 'A', 'C', 'A', 'A', 'A', 'A', 'A', 'A', 'C',
            'A', 'A', 'B', 'C', 'C', 'A', 'A', 'A', 'B', 'D',
            'A', 'C', 'C', 'B',
          ],
          part2: [
            { a: 'Đ', b: 'S', c: 'Đ', d: 'Đ' },
            { a: 'Đ', b: 'Đ', c: 'Đ', d: 'Đ' },
            { a: 'Đ', b: 'Đ', c: 'S', d: 'S' },
            { a: 'Đ', b: 'S', c: 'Đ', d: 'S' },
          ],
        },
      },
    };
    await onSaveExam(sampleExam);
    await onSelectActiveExam(sampleExam.id);
  };

  const handleSaveForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingExam) return;
    const toSave: Exam = {
      ...editingExam,
      name: editingExam.name.trim() || 'Bài kiểm tra mới',
      subject: editingExam.subject.trim() || 'Chưa đặt môn',
      updatedAt: Date.now(),
    };
    await onSaveExam(toSave);
    if (isNewExam || !activeExamId) {
      await onSelectActiveExam(toSave.id);
    }
    setEditingExam(null);
  };

  const keyEditorExam = exams.find((ex) => ex.id === keyEditorExamId) || null;

  return (
    <div className="space-y-4 pb-24">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Kỳ thi & Đáp án</h1>
          <p className="text-xs text-slate-500">
            Cấu hình số câu, thang điểm và nạp mã đề trước khi quét
          </p>
        </div>
        <button
          onClick={openCreateModal}
          className="flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2.5 text-sm font-semibold text-white shadow-sm active:bg-emerald-700"
        >
          <Plus className="h-4 w-4" /> Tạo kỳ thi
        </button>
      </div>

      {exams.length === 0 && (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-6 text-center">
          <BookOpen className="mx-auto h-10 w-10 text-slate-300" />
          <h2 className="mt-2 text-base font-bold text-slate-800">
            Chưa có kỳ thi nào
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            Tạo kỳ thi mới hoặc dùng nhanh bài mẫu chuẩn Tin học 10 (24 câu Phần I + 4 câu Phần II, mã đề 0284).
          </p>
          <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:justify-center">
            <button
              onClick={createSampleExam}
              className="flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white"
            >
              <Sparkles className="h-4 w-4 text-amber-300" /> Tạo bài mẫu Tin học 10
            </button>
            <button
              onClick={openCreateModal}
              className="flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700"
            >
              <Plus className="h-4 w-4" /> Tự tạo từ đầu
            </button>
          </div>
        </div>
      )}

      <div className="space-y-3">
        {exams.map((exam) => {
          const isActive = exam.id === activeExamId;
          const keyCount = Object.keys(exam.answerKeys).length;
          const maxScore =
            exam.part1Count * exam.part1PointsPerQuestion +
            exam.part2Count *
              (exam.part2ScoringMode === 'linear'
                ? 4 * exam.part2PointsPerSubItem
                : exam.part2Weights[4]);
          const linkedClass = classes.find((c) => c.id === exam.classId);

          return (
            <div
              key={exam.id}
              className={`rounded-2xl border bg-white p-4 shadow-xs transition ${
                isActive ? 'border-emerald-500 ring-1 ring-emerald-500' : 'border-slate-200'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <h3 className="truncate text-base font-bold text-slate-900">
                      {exam.name}
                    </h3>
                    {isActive && (
                      <span className="shrink-0 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-800">
                        Đang chọn chấm
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {exam.subject}
                    {linkedClass ? ` • Lớp ${linkedClass.name}` : ''}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-1.5 text-[11px] font-medium text-slate-600">
                    <span className="rounded-lg bg-slate-100 px-2 py-1">
                      P1: {exam.part1Count} câu ({exam.part1PointsPerQuestion}đ)
                    </span>
                    <span className="rounded-lg bg-slate-100 px-2 py-1">
                      P2: {exam.part2Count} câu (
                      {exam.part2ScoringMode === 'moet'
                        ? 'Chuẩn Bộ'
                        : exam.part2ScoringMode === 'linear'
                          ? 'Tuyến tính'
                          : 'Tùy chỉnh'}
                      )
                    </span>
                    <span className="rounded-lg bg-slate-100 px-2 py-1">
                      Thang {Math.round(maxScore * 100) / 100}đ
                    </span>
                    <span
                      className={`rounded-lg px-2 py-1 font-semibold ${
                        keyCount > 0
                          ? 'bg-emerald-50 text-emerald-700'
                          : 'bg-amber-50 text-amber-700'
                      }`}
                    >
                      {keyCount} mã đề
                    </span>
                  </div>
                </div>
              </div>

              <div className="mt-3 flex flex-wrap gap-2 border-t border-slate-100 pt-3">
                {!isActive && (
                  <button
                    onClick={() => onSelectActiveExam(exam.id)}
                    className="flex items-center gap-1 rounded-xl bg-slate-900 px-3 py-2 text-xs font-semibold text-white"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" /> Chọn để chấm
                  </button>
                )}
                <button
                  onClick={() => setKeyEditorExamId(exam.id)}
                  className="flex items-center gap-1 rounded-xl bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-800"
                >
                  <KeyRound className="h-3.5 w-3.5" /> Đáp án ({keyCount})
                </button>
                <button
                  onClick={() => {
                    setIsNewExam(false);
                    setEditingExam({ ...exam, part2Weights: [...exam.part2Weights] });
                  }}
                  className="flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700"
                >
                  <Edit3 className="h-3.5 w-3.5" /> Sửa cấu hình
                </button>
                <button
                  onClick={() => {
                    if (
                      window.confirm(
                        `Xóa kỳ thi "${exam.name}" và toàn bộ bài đã chấm của kỳ thi này?`,
                      )
                    ) {
                      onDeleteExam(exam.id);
                    }
                  }}
                  className="ml-auto flex items-center gap-1 rounded-xl px-2.5 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Create / Edit Exam Modal */}
      {editingExam && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 sm:items-center">
          <form
            onSubmit={handleSaveForm}
            className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-white p-5 pb-safe sm:rounded-3xl"
          >
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-lg font-bold text-slate-900">
                {isNewExam ? 'Tạo kỳ thi mới' : 'Cấu hình kỳ thi'}
              </h2>
              <button
                type="button"
                onClick={() => setEditingExam(null)}
                className="rounded-full p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-4">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Tên kỳ thi
                </label>
                <input
                  type="text"
                  required
                  placeholder="VD: Kiểm tra cuối HK1 - Tin học 10"
                  value={editingExam.name}
                  onChange={(e) =>
                    setEditingExam({ ...editingExam, name: e.target.value })
                  }
                  className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Môn học
                  </label>
                  <input
                    type="text"
                    placeholder="VD: Tin học 10"
                    value={editingExam.subject}
                    onChange={(e) =>
                      setEditingExam({ ...editingExam, subject: e.target.value })
                    }
                    className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm focus:border-emerald-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Gắn danh sách lớp
                  </label>
                  <select
                    value={editingExam.classId || ''}
                    onChange={(e) =>
                      setEditingExam({
                        ...editingExam,
                        classId: e.target.value || undefined,
                      })
                    }
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm focus:border-emerald-500 focus:outline-none"
                  >
                    <option value="">-- Không gắn lớp --</option>
                    {classes.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.students.length} HS)
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 rounded-2xl bg-slate-50 p-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Số câu Phần I (1–40)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={40}
                    value={editingExam.part1Count}
                    onChange={(e) =>
                      setEditingExam({
                        ...editingExam,
                        part1Count: Math.max(
                          1,
                          Math.min(40, Number(e.target.value) || 1),
                        ),
                      })
                    }
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-bold"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Điểm / câu Phần I
                  </label>
                  <input
                    type="number"
                    step="0.05"
                    min={0}
                    value={editingExam.part1PointsPerQuestion}
                    onChange={(e) =>
                      setEditingExam({
                        ...editingExam,
                        part1PointsPerQuestion: Number(e.target.value) || 0,
                      })
                    }
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-bold"
                  />
                </div>
              </div>

              <div className="space-y-3 rounded-2xl bg-slate-50 p-3">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Số câu Phần II Đ/S (0–8)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={8}
                      value={editingExam.part2Count}
                      onChange={(e) =>
                        setEditingExam({
                          ...editingExam,
                          part2Count: Math.max(
                            0,
                            Math.min(8, Number(e.target.value) || 0),
                          ),
                        })
                      }
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-bold"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Cách tính điểm Phần II
                    </label>
                    <select
                      value={editingExam.part2ScoringMode}
                      onChange={(e) => {
                        const mode = e.target.value as Part2ScoringMode;
                        setEditingExam({
                          ...editingExam,
                          part2ScoringMode: mode,
                          part2Weights:
                            mode === 'moet'
                              ? [...DEFAULT_WEIGHTS]
                              : editingExam.part2Weights,
                        });
                      }}
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-semibold"
                    >
                      <option value="moet">Chuẩn Bộ GD (0.1/0.25/0.5/1)</option>
                      <option value="linear">Tuyến tính (đều nhau)</option>
                      <option value="custom">Tùy chỉnh 4 mức</option>
                    </select>
                  </div>
                </div>

                {editingExam.part2Count > 0 &&
                  editingExam.part2ScoringMode === 'linear' && (
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700">
                        Điểm mỗi ý a/b/c/d đúng
                      </label>
                      <input
                        type="number"
                        step="0.05"
                        min={0}
                        value={editingExam.part2PointsPerSubItem}
                        onChange={(e) =>
                          setEditingExam({
                            ...editingExam,
                            part2PointsPerSubItem: Number(e.target.value) || 0,
                          })
                        }
                        className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-bold"
                      />
                    </div>
                  )}

                {editingExam.part2Count > 0 &&
                  editingExam.part2ScoringMode === 'custom' && (
                    <div className="grid grid-cols-4 gap-2">
                      {[1, 2, 3, 4].map((cnt) => (
                        <div key={cnt}>
                          <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                            Đúng {cnt} ý
                          </label>
                          <input
                            type="number"
                            step="0.05"
                            min={0}
                            value={editingExam.part2Weights[cnt]}
                            onChange={(e) => {
                              const nextW = [...editingExam.part2Weights] as [
                                number,
                                number,
                                number,
                                number,
                                number,
                              ];
                              nextW[cnt] = Number(e.target.value) || 0;
                              setEditingExam({
                                ...editingExam,
                                part2Weights: nextW,
                              });
                            }}
                            className="w-full rounded-xl border border-slate-300 bg-white px-2 py-1.5 text-sm font-bold"
                          />
                        </div>
                      ))}
                    </div>
                  )}
              </div>

              <button
                type="submit"
                className="w-full rounded-xl bg-emerald-600 py-3 text-sm font-bold text-white shadow-sm active:bg-emerald-700"
              >
                {isNewExam ? 'Lưu kỳ thi' : 'Cập nhật cấu hình'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Answer Key Editor Overlay */}
      {keyEditorExam && (
        <AnswerKeyEditor
          exam={keyEditorExam}
          onUpdateKeys={async (nextKeys) => {
            await onSaveExam({
              ...keyEditorExam,
              answerKeys: nextKeys,
              updatedAt: Date.now(),
            });
          }}
          onClose={() => setKeyEditorExamId(null)}
        />
      )}
    </div>
  );
};
