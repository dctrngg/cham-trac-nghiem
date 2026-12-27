import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  Search,
  UserCheck,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { gradeSubmission, normalizeStt, resolveAnswerKey } from '../core/grading';
import { renderAnnotatedSheet } from '../omr/renderer';
import type { OmrResult } from '../omr/types';
import type {
  Choice,
  ClassRoom,
  Exam,
  Part2QuestionAnswer,
  SttMode,
  SubItemKey,
  Submission,
  TrueFalse,
} from '../types/models';

export interface ReviewTarget {
  mode: 'new' | 'edit';
  submission: Submission;
  omrResult?: OmrResult;
  batchIndex?: number;
  batchTotal?: number;
}

interface QuickReviewModalProps {
  target: ReviewTarget;
  exam: Exam;
  classRoom?: ClassRoom;
  classes?: ClassRoom[];
  existingSubmissions?: Submission[];
  sttMode?: SttMode;
  onChangeActiveClass?: (classId: string) => void;
  onGoToSettings?: () => void;
  onSave: (submission: Submission) => Promise<void>;
  onCancel: () => void;
}

function findStudentInClass(cls: ClassRoom | undefined, rawSbd: string) {
  if (!cls || !rawSbd.trim()) return undefined;
  const targetStt = normalizeStt(rawSbd);
  return cls.students.find((st) => {
    if (targetStt !== null && st.stt !== undefined && st.stt === targetStt) {
      return true;
    }
    return st.sbd.trim() === rawSbd.trim();
  });
}

const CHOICES: Choice[] = ['A', 'B', 'C', 'D'];
const SUB_KEYS: SubItemKey[] = ['a', 'b', 'c', 'd'];

export const QuickReviewModal: React.FC<QuickReviewModalProps> = ({
  target,
  exam,
  classRoom,
  classes,
  existingSubmissions,
  sttMode = 'left2',
  onChangeActiveClass,
  onGoToSettings,
  onSave,
  onCancel,
}) => {
  const initial = target.submission;
  const [examCode, setExamCode] = useState(initial.examCode);
  const [sbd, setSbd] = useState(initial.sbd);
  const [studentName, setStudentName] = useState(initial.studentName);
  const [className, setClassName] = useState(initial.className);
  const [selectedClassId, setSelectedClassId] = useState(
    initial.classId || classRoom?.id || '',
  );
  const [part1Answers, setPart1Answers] = useState<(Choice | null)[]>(
    () => [...initial.part1Answers],
  );
  const [part2Answers, setPart2Answers] = useState<Part2QuestionAnswer[]>(() =>
    initial.part2Answers.map((q) => ({ ...q })),
  );
  const [ambiguousItems, setAmbiguousItems] = useState<string[]>(
    () => [...initial.ambiguousItems],
  );
  const [manualEdited, setManualEdited] = useState(
    initial.flags.includes('manual_edited'),
  );
  const [showFullGrid, setShowFullGrid] = useState(false);
  const [showRosterPicker, setShowRosterPicker] = useState(false);
  const [rosterSearch, setRosterSearch] = useState('');
  const [zoomSheet, setZoomSheet] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [previewBlob, setPreviewBlob] = useState<Blob | undefined>(
    initial.annotatedImageBlob,
  );

  // Sync state only when switching to a different submission ID (avoid wiping edits on parent re-renders)
  useEffect(() => {
    setExamCode(target.submission.examCode);
    setSbd(target.submission.sbd);
    setStudentName(target.submission.studentName);
    setClassName(target.submission.className);
    setSelectedClassId(target.submission.classId || classRoom?.id || '');
    setPart1Answers([...target.submission.part1Answers]);
    setPart2Answers(target.submission.part2Answers.map((q) => ({ ...q })));
    setAmbiguousItems([...target.submission.ambiguousItems]);
    setManualEdited(target.submission.flags.includes('manual_edited'));
    setPreviewBlob(target.submission.annotatedImageBlob);
    setShowRosterPicker(false);
    setZoomSheet(false);
    setSaveError('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target.submission.id]);

  const activeClassRoom = useMemo(
    () => (classes && classes.find((c) => c.id === selectedClassId)) || classRoom,
    [classes, selectedClassId, classRoom],
  );

  const gradeResult = useMemo(
    () =>
      gradeSubmission(exam, examCode, part1Answers, part2Answers, ambiguousItems, {
        sbd,
        manualEdited,
      }),
    [exam, examCode, part1Answers, part2Answers, ambiguousItems, sbd, manualEdited],
  );

  const { matchedCode, key: matchedKey } = useMemo(
    () => resolveAnswerKey(exam, examCode),
    [exam, examCode],
  );

  // Re-render annotated overlay when answers or examCode change on a newly scanned OMR result
  useEffect(() => {
    if (!target.omrResult) return;
    let cancelled = false;
    renderAnnotatedSheet(
      target.omrResult,
      exam,
      matchedCode || examCode,
      part1Answers,
      part2Answers,
      gradeResult,
      matchedKey,
      { sbd, studentName, className },
    ).then((artifacts) => {
      if (!cancelled && artifacts.annotatedImageBlob) {
        setPreviewBlob(artifacts.annotatedImageBlob);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [
    target.omrResult,
    exam,
    examCode,
    matchedCode,
    matchedKey,
    part1Answers,
    part2Answers,
    gradeResult,
    sbd,
    studentName,
    className,
  ]);

  const previewUrl = useMemo(() => {
    if (!previewBlob) return '';
    return URL.createObjectURL(previewBlob);
  }, [previewBlob]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  // Auto-match student from roster when STT / SBD changes
  const handleSbdChange = (val: string) => {
    setSbd(val);
    setManualEdited(true);
    if (activeClassRoom) {
      const found = findStudentInClass(activeClassRoom, val);
      if (found) {
        setStudentName(found.name);
        setClassName(found.className || activeClassRoom.name);
      } else {
        setStudentName('');
        setClassName(activeClassRoom.name);
      }
    }
  };

  const handleClassSwitch = (nextClassId: string) => {
    setSelectedClassId(nextClassId);
    onChangeActiveClass?.(nextClassId);
    const nextCls = classes?.find((c) => c.id === nextClassId);
    const found = findStudentInClass(nextCls, sbd);
    if (found) {
      setStudentName(found.name);
      setClassName(found.className || nextCls?.name || '');
    } else {
      setStudentName('');
      setClassName(nextCls?.name || '');
    }
    setManualEdited(true);
  };

  const togglePart1Answer = (qIdx: number, choice: Choice) => {
    setPart1Answers((prev) => {
      const next = [...prev];
      next[qIdx] = next[qIdx] === choice ? null : choice;
      return next;
    });
    setAmbiguousItems((prev) => prev.filter((id) => id !== `I.${qIdx + 1}`));
    setManualEdited(true);
  };

  const togglePart2Answer = (
    qIdx: number,
    subKey: SubItemKey,
    val: TrueFalse,
  ) => {
    setPart2Answers((prev) => {
      const next = prev.map((q) => ({ ...q }));
      const cur = next[qIdx]?.[subKey] ?? null;
      next[qIdx] = {
        ...(next[qIdx] || { a: null, b: null, c: null, d: null }),
        [subKey]: cur === val ? null : val,
      };
      return next;
    });
    setAmbiguousItems((prev) =>
      prev.filter((id) => id !== `II.${qIdx + 1}${subKey}`),
    );
    setManualEdited(true);
  };

  const duplicateMatch = useMemo(() => {
    if (target.mode !== 'new' || !existingSubmissions || !sbd.trim()) {
      return undefined;
    }
    const targetStt = normalizeStt(sbd);
    return existingSubmissions.find((s) => {
      if (s.examId !== exam.id) return false;
      const sameClass =
        (s.classId && selectedClassId && s.classId === selectedClassId) ||
        (!s.classId && !selectedClassId);
      if (!sameClass) return false;
      const sStt = normalizeStt(s.sbd);
      if (targetStt !== null && sStt !== null) {
        return sStt === targetStt;
      }
      return s.sbd.trim() === sbd.trim();
    });
  }, [target.mode, existingSubmissions, exam.id, selectedClassId, sbd]);

  const handleConfirmSave = async () => {
    if (
      !gradeResult.hasKey &&
      !window.confirm(
        'Mã đề hiện chưa khớp đáp án (điểm đang là 0đ). Bạn vẫn muốn lưu bài này?',
      )
    ) {
      return;
    }

    if (
      !sbd.trim() &&
      !studentName.trim() &&
      !window.confirm(
        'Phiếu này đang trống STT và Họ tên nên chưa thể tự ghép vào file Excel lớp. Bạn vẫn muốn lưu?',
      )
    ) {
      return;
    }

    let saveId = initial.id;
    if (target.mode === 'new' && duplicateMatch) {
      const ok = window.confirm(
        `STT ${sbd.trim()} (${studentName.trim() || duplicateMatch.studentName || 'HS'}) đã có bài chấm trước đó (${duplicateMatch.totalScore} đ).\n\nBấm OK để LƯU ĐÈ (thay bài cũ bằng ${gradeResult.totalScore} đ).\nBấm Hủy để quay lại kiểm tra.`,
      );
      if (!ok) return;
      saveId = duplicateMatch.id;
    }

    setSaving(true);
    setSaveError('');
    try {
      const finalSub: Submission = {
        ...initial,
        id: saveId,
        classId: selectedClassId || initial.classId || activeClassRoom?.id,
        sbd: sbd.trim(),
        studentName: studentName.trim(),
        className: className.trim(),
        examCode: (matchedCode || examCode).trim(),
        part1Answers,
        part2Answers,
        part1CorrectCount: gradeResult.part1CorrectCount,
        part1Score: gradeResult.part1Score,
        part2Score: gradeResult.part2Score,
        totalScore: gradeResult.totalScore,
        flags: gradeResult.flags,
        ambiguousItems,
        annotatedImageBlob: previewBlob,
      };
      await onSave(finalSub);
    } catch (err) {
      setSaveError(
        err instanceof Error
          ? err.message
          : 'Không thể lưu bài chấm trên trình duyệt này.',
      );
    } finally {
      setSaving(false);
    }
  };

  const availableCodes = Object.keys(exam.answerKeys).sort();
  const matchedInActiveClass = useMemo(
    () => Boolean(findStudentInClass(activeClassRoom, sbd)),
    [activeClassRoom, sbd],
  );
  const filteredStudents = useMemo(() => {
    if (!activeClassRoom) return [];
    const q = rosterSearch.trim().toLowerCase();
    if (!q) return activeClassRoom.students.slice(0, 50);
    return activeClassRoom.students
      .filter(
        (st) =>
          st.name.toLowerCase().includes(q) ||
          st.sbd.toLowerCase().includes(q) ||
          (st.stt !== undefined && String(st.stt).includes(q)),
      )
      .slice(0, 50);
  }, [activeClassRoom, rosterSearch]);

  const flaggedQuestions = useMemo(() => {
    const items: { part: 1 | 2; qIdx: number; subKey?: SubItemKey; label: string }[] = [];
    for (const id of ambiguousItems) {
      if (id.startsWith('I.')) {
        const qIdx = Number(id.slice(2)) - 1;
        if (qIdx >= 0 && qIdx < exam.part1Count) {
          items.push({ part: 1, qIdx, label: `Phần I - Câu ${qIdx + 1}` });
        }
      } else if (id.startsWith('II.')) {
        const m = id.match(/^II\.(\d+)([abcd])$/);
        if (m) {
          const qIdx = Number(m[1]) - 1;
          const sk = m[2] as SubItemKey;
          if (qIdx >= 0 && qIdx < exam.part2Count) {
            items.push({
              part: 2,
              qIdx,
              subKey: sk,
              label: `Phần II - Câu ${qIdx + 1}${sk}`,
            });
          }
        }
      }
    }
    return items;
  }, [ambiguousItems, exam.part1Count, exam.part2Count]);

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-slate-100">
      {/* Top Score Header */}
      <div className="flex items-center justify-between border-b border-slate-200 bg-slate-900 px-4 py-3 text-white pt-safe">
        <div>
          <div className="flex items-center gap-2">
            <span className="text-xs font-medium text-slate-300">
              {target.mode === 'new' ? 'Duyệt nhanh bài quét' : 'Xem & Sửa bài'}
            </span>
            {target.batchTotal && target.batchTotal > 1 && (
              <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[11px] font-bold text-emerald-300">
                Ảnh {target.batchIndex}/{target.batchTotal}
              </span>
            )}
          </div>
          <div className="mt-0.5 flex items-baseline gap-2.5">
            <span className="text-2xl font-extrabold text-emerald-400">
              {gradeResult.hasKey ? `${gradeResult.totalScore} đ` : 'Chưa có ĐA'}
            </span>
            {gradeResult.hasKey && (
              <span className="text-xs text-slate-300">
                P1: {gradeResult.part1Score}đ ({gradeResult.part1CorrectCount}/
                {exam.part1Count}) • P2: {gradeResult.part2Score}đ
              </span>
            )}
          </div>
          <div
            className={`mt-1 text-xs font-semibold ${
              studentName.trim() ? 'text-sky-200' : 'text-amber-300'
            }`}
          >
            STT {sbd.trim() || '--'} • {studentName.trim() || 'Chưa khớp tên HS'} •{' '}
            {className.trim() ? `Lớp ${className.trim()}` : 'Chưa chọn lớp'}
          </div>
        </div>
        <button
          onClick={onCancel}
          className="rounded-full bg-slate-800 p-2 text-slate-300 active:bg-slate-700"
          aria-label="Đóng"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 space-y-3 overflow-y-auto p-3 pb-28">
        {/* Invalid Exam Code Warning */}
        {!gradeResult.hasKey && (
          <div className="rounded-2xl border border-rose-300 bg-rose-50 p-3 text-rose-900">
            <div className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" />
              <div className="text-xs">
                <p className="font-bold">
                  Mã đề đọc được ({examCode || 'trống'}) chưa có trong bộ đáp án!
                </p>
                <p className="mt-0.5 text-rose-700">
                  Hãy đối chiếu ảnh <strong>Mã đề viết tay</strong> bên dưới và chạm chọn lại mã đề đúng:
                </p>
                {availableCodes.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {availableCodes.map((c) => (
                      <button
                        key={c}
                        onClick={() => {
                          setExamCode(c);
                          setManualEdited(true);
                        }}
                        className="rounded-lg bg-rose-600 px-2.5 py-1 text-xs font-bold text-white active:bg-rose-700"
                      >
                        Chọn mã {c}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Handwriting Verification Strip: Mã đề + Họ tên */}
        <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xs">
          {/* Mã đề */}
          <div className="flex items-center gap-3">
            {initial.codeCropDataUrl && (
              <img
                src={initial.codeCropDataUrl}
                alt="Mã đề viết tay"
                className="h-14 w-24 shrink-0 rounded-lg border border-slate-200 object-contain bg-slate-50"
              />
            )}
            <div className="min-w-0 flex-1">
              <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Mã đề (Tô: {initial.detectedExamCode || 'trống'})
              </label>
              <div className="mt-1 flex gap-2">
                <input
                  type="text"
                  value={examCode}
                  onChange={(e) => {
                    setExamCode(e.target.value);
                    setManualEdited(true);
                  }}
                  placeholder="VD: 0284"
                  className={`w-full rounded-xl border px-3 py-1.5 text-sm font-bold focus:outline-none ${
                    gradeResult.hasKey
                      ? 'border-slate-300 text-slate-900 focus:border-emerald-500'
                      : 'border-rose-400 bg-rose-50 text-rose-900'
                  }`}
                />
                {availableCodes.length > 0 && (
                  <select
                    value={matchedCode || ''}
                    onChange={(e) => {
                      if (e.target.value) {
                        setExamCode(e.target.value);
                        setManualEdited(true);
                      }
                    }}
                    className="rounded-xl border border-slate-300 bg-slate-50 px-2 py-1.5 text-xs font-semibold text-slate-700"
                  >
                    <option value="">Chọn mã...</option>
                    {availableCodes.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            </div>
          </div>

          {/* Họ tên viết tay & SBD */}
          <div className="border-t border-slate-100 pt-3 space-y-2">
            {initial.nameCropDataUrl && (
              <div>
                <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  Phòng thi & Họ tên viết tay trên phiếu
                </div>
                <img
                  src={initial.nameCropDataUrl}
                  alt="Họ tên thí sinh viết tay"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 object-contain"
                />
              </div>
            )}

            {(!classes || classes.length === 0) ? (
              <div className="flex items-start justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 p-2.5 text-xs text-amber-900">
                <span>
                  Chưa nạp danh sách lớp (0 lớp) nên chưa tự hiện Họ tên. Hãy mở đúng link riêng có{' '}
                  <code className="font-mono font-bold">#k=...</code> hoặc vào tab Lớp &amp; CĐ.
                </span>
                {onGoToSettings && (
                  <button
                    type="button"
                    onClick={onGoToSettings}
                    className="shrink-0 rounded-lg bg-amber-600 px-2.5 py-1 text-[11px] font-bold text-white"
                  >
                    Nạp lớp
                  </button>
                )}
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2">
                <div className="flex items-center gap-2">
                  <label className="text-[11px] font-semibold text-slate-600">
                    Lớp đang đối chiếu
                  </label>
                  <select
                    value={activeClassRoom?.id || ''}
                    onChange={(e) => handleClassSwitch(e.target.value)}
                    className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-bold text-slate-900"
                  >
                    {classes.map((c) => (
                      <option key={c.id} value={c.id}>
                        Lớp {c.name} ({c.students.length} HS)
                      </option>
                    ))}
                  </select>
                </div>
                {matchedInActiveClass ? (
                  <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-700">
                    Đã khớp
                  </span>
                ) : (
                  <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                    Không thấy STT {sbd.trim() || '--'} trong lớp {activeClassRoom?.name || ''}
                  </span>
                )}
              </div>
            )}

            {duplicateMatch && (
              <div className="flex items-start gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-2.5 py-2 text-[11px] font-semibold text-amber-900">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
                <span>
                  Học sinh này đã có bài chấm trước đó ({duplicateMatch.totalScore} đ). Khi bấm Lưu sẽ hỏi lưu đè thay bài cũ để tránh trùng.
                </span>
              </div>
            )}

            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-500">
                  {sttMode === 'left2' ? 'STT (2 số)' : 'SBD'}
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={sbd}
                  onChange={(e) => handleSbdChange(e.target.value)}
                  placeholder="Trống"
                  className={`w-full rounded-xl border px-2.5 py-1.5 text-sm font-semibold ${
                    !sbd.trim()
                      ? 'border-amber-300 bg-amber-50'
                      : 'border-slate-300'
                  }`}
                />
              </div>
              <div className="col-span-2">
                <label className="mb-1 block text-[11px] font-semibold text-slate-500">
                  Họ và tên thí sinh
                </label>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={studentName}
                    onChange={(e) => {
                      setStudentName(e.target.value);
                      setManualEdited(true);
                    }}
                    placeholder="Gõ tên hoặc chọn lớp"
                    className="min-w-0 flex-1 rounded-xl border border-slate-300 px-2.5 py-1.5 text-sm font-semibold"
                  />
                  {activeClassRoom && activeClassRoom.students.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setShowRosterPicker(!showRosterPicker)}
                      className="flex shrink-0 items-center gap-1 rounded-xl bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-white"
                      title="Chọn từ danh sách lớp"
                    >
                      <UserCheck className="h-4 w-4" /> Lớp
                    </button>
                  )}
                </div>
              </div>
            </div>

            {showRosterPicker && activeClassRoom && (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-2.5 space-y-2">
                <div className="flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5">
                  <Search className="h-4 w-4 text-slate-400" />
                  <input
                    type="text"
                    value={rosterSearch}
                    onChange={(e) => setRosterSearch(e.target.value)}
                    placeholder={`Tìm trong lớp ${activeClassRoom.name}...`}
                    className="w-full text-xs focus:outline-none"
                  />
                </div>
                <div className="max-h-36 space-y-1 overflow-y-auto">
                  {filteredStudents.map((st, idx) => (
                    <button
                      key={`${st.sbd}_${idx}`}
                      onClick={() => {
                        const nextId =
                          sttMode === 'left2' && st.stt !== undefined
                            ? String(st.stt).padStart(2, '0')
                            : st.sbd;
                        setSbd(nextId);
                        setStudentName(st.name);
                        setClassName(st.className || activeClassRoom.name);
                        setShowRosterPicker(false);
                        setManualEdited(true);
                      }}
                      className="flex w-full items-center justify-between rounded-lg bg-white px-2.5 py-1.5 text-left text-xs hover:bg-emerald-50"
                    >
                      <span className="font-semibold text-slate-800">
                        {st.stt !== undefined ? `#${String(st.stt).padStart(2, '0')} — ` : ''}
                        {st.name}
                      </span>
                      <span className="font-mono text-slate-500">
                        {st.sbd || st.className}
                      </span>
                    </button>
                  ))}
                  {filteredStudents.length === 0 && (
                    <div className="py-2 text-center text-xs text-slate-400">
                      Không tìm thấy học sinh phù hợp
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Flagged / Ambiguous Bubbles */}
        {flaggedQuestions.length > 0 && (
          <div className="rounded-2xl border border-amber-300 bg-amber-50 p-3 space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-bold text-amber-900">
              <AlertTriangle className="h-4 w-4 text-amber-600" />
              Có {flaggedQuestions.length} câu tô mờ / nghi tô đúp (chạm để chốt):
            </div>
            <div className="space-y-2">
              {flaggedQuestions.map((item) =>
                item.part === 1 ? (
                  <div
                    key={item.label}
                    className="flex items-center justify-between rounded-xl bg-white px-3 py-2"
                  >
                    <span className="text-xs font-bold text-slate-800">
                      {item.label}
                    </span>
                    <div className="flex gap-1.5">
                      {CHOICES.map((c) => (
                        <button
                          key={c}
                          onClick={() => togglePart1Answer(item.qIdx, c)}
                          className={`h-8 w-9 rounded-lg text-xs font-bold ${
                            part1Answers[item.qIdx] === c
                              ? 'bg-emerald-600 text-white'
                              : 'border border-slate-200 bg-slate-50 text-slate-700'
                          }`}
                        >
                          {c}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div
                    key={item.label}
                    className="flex items-center justify-between rounded-xl bg-white px-3 py-2"
                  >
                    <span className="text-xs font-bold text-slate-800">
                      {item.label}
                    </span>
                    <div className="flex gap-1.5">
                      {(['Đ', 'S'] as TrueFalse[]).map((tf) => (
                        <button
                          key={tf}
                          onClick={() =>
                            togglePart2Answer(item.qIdx, item.subKey!, tf)
                          }
                          className={`h-8 w-10 rounded-lg text-xs font-bold ${
                            part2Answers[item.qIdx]?.[item.subKey!] === tf
                              ? 'bg-emerald-600 text-white'
                              : 'border border-slate-200 bg-slate-50 text-slate-700'
                          }`}
                        >
                          {tf}
                        </button>
                      ))}
                    </div>
                  </div>
                ),
              )}
            </div>
          </div>
        )}

        {/* Annotated Sheet Image */}
        {previewUrl && (
          <div className="rounded-2xl border border-slate-200 bg-white p-3">
            <div className="mb-2 flex items-center justify-between">
              <div className="flex items-center gap-3 text-[11px] font-semibold">
                <span className="flex items-center gap-1 text-emerald-700">
                  <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" /> Đúng
                </span>
                <span className="flex items-center gap-1 text-rose-700">
                  <span className="h-2.5 w-2.5 rounded-full bg-rose-500" /> Sai
                </span>
                <span className="flex items-center gap-1 text-amber-700">
                  <span className="h-2.5 w-2.5 rounded-full bg-amber-500" /> Nghi ngờ
                </span>
              </div>
              <button
                onClick={() => setZoomSheet(!zoomSheet)}
                className="flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-xs font-semibold text-slate-700"
              >
                {zoomSheet ? (
                  <>
                    <ZoomOut className="h-3.5 w-3.5" /> Thu gọn
                  </>
                ) : (
                  <>
                    <ZoomIn className="h-3.5 w-3.5" /> Phóng to
                  </>
                )}
              </button>
            </div>
            <div className="overflow-auto rounded-xl border border-slate-100 bg-slate-50">
              <img
                src={previewUrl}
                alt="Phiếu đã chấm"
                className={zoomSheet ? 'w-[170%] max-w-none' : 'w-full'}
              />
            </div>
          </div>
        )}

        {/* Collapsible Full Answer Override Grid */}
        <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
          <button
            onClick={() => setShowFullGrid(!showFullGrid)}
            className="flex w-full items-center justify-between px-4 py-3 text-left text-sm font-bold text-slate-800"
          >
            <span>Chạm để sửa toàn bộ đáp án bài làm</span>
            {showFullGrid ? (
              <ChevronUp className="h-4 w-4 text-slate-500" />
            ) : (
              <ChevronDown className="h-4 w-4 text-slate-500" />
            )}
          </button>

          {showFullGrid && (
            <div className="border-t border-slate-100 p-3 space-y-4">
              <div className="space-y-1.5">
                <div className="text-xs font-bold uppercase text-slate-500">
                  Phần I ({exam.part1Count} câu)
                </div>
                {Array.from({ length: exam.part1Count }, (_, idx) => {
                  const status = gradeResult.part1Statuses[idx];
                  const expected = matchedKey?.part1[idx];
                  return (
                    <div
                      key={idx}
                      className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-1.5"
                    >
                      <div className="text-xs font-bold text-slate-700">
                        Câu {idx + 1}
                        {expected && status === 'wrong' && (
                          <span className="ml-1.5 text-[11px] font-semibold text-emerald-700">
                            (ĐA: {expected})
                          </span>
                        )}
                      </div>
                      <div className="flex gap-1.5">
                        {CHOICES.map((c) => {
                          const isSelected = part1Answers[idx] === c;
                          return (
                            <button
                              key={c}
                              onClick={() => togglePart1Answer(idx, c)}
                              className={`h-8 w-9 rounded-lg text-xs font-bold ${
                                isSelected
                                  ? status === 'correct'
                                    ? 'bg-emerald-600 text-white'
                                    : status === 'wrong'
                                      ? 'bg-rose-600 text-white'
                                      : 'bg-slate-800 text-white'
                                  : 'border border-slate-200 bg-white text-slate-700'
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

              {exam.part2Count > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-bold uppercase text-slate-500">
                    Phần II ({exam.part2Count} câu)
                  </div>
                  {Array.from({ length: exam.part2Count }, (_, qIdx) => {
                    const qAns = part2Answers[qIdx];
                    const statusQ = gradeResult.part2Statuses[qIdx];
                    return (
                      <div
                        key={qIdx}
                        className="rounded-xl border border-slate-200 p-2.5 space-y-1.5"
                      >
                        <div className="flex items-center justify-between text-xs font-bold text-slate-800">
                          <span>Câu {qIdx + 1}</span>
                          <span className="text-emerald-700">
                            +{statusQ?.score ?? 0}đ
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-1.5">
                          {SUB_KEYS.map((sk) => {
                            const st = statusQ?.[sk];
                            return (
                              <div
                                key={sk}
                                className="flex items-center justify-between rounded-lg bg-slate-50 px-2 py-1"
                              >
                                <span className="text-xs font-bold">{sk})</span>
                                <div className="flex gap-1">
                                  {(['Đ', 'S'] as TrueFalse[]).map((tf) => {
                                    const active = qAns?.[sk] === tf;
                                    return (
                                      <button
                                        key={tf}
                                        onClick={() =>
                                          togglePart2Answer(qIdx, sk, tf)
                                        }
                                        className={`h-7 w-8 rounded text-xs font-bold ${
                                          active
                                            ? st === 'correct'
                                              ? 'bg-emerald-600 text-white'
                                              : st === 'wrong'
                                                ? 'bg-rose-600 text-white'
                                                : 'bg-slate-800 text-white'
                                            : 'border border-slate-200 bg-white text-slate-700'
                                        }`}
                                      >
                                        {tf}
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {saveError && (
        <div className="fixed inset-x-0 bottom-[66px] z-50 mx-3 rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-800 shadow-lg">
          {saveError}
        </div>
      )}

      {/* Sticky Bottom Actions */}
      <div className="fixed inset-x-0 bottom-0 flex gap-3 border-t border-slate-200 bg-white px-4 py-3 pb-safe">
        <button
          onClick={onCancel}
          disabled={saving}
          className="flex-1 rounded-xl border border-slate-300 bg-white py-3 text-sm font-bold text-slate-700 active:bg-slate-100"
        >
          {target.mode === 'new' ? 'Hủy / Quét lại' : 'Đóng'}
        </button>
        <button
          onClick={handleConfirmSave}
          disabled={saving}
          className="flex flex-[2] items-center justify-center gap-1.5 rounded-xl bg-emerald-600 py-3 text-sm font-bold text-white shadow-sm active:bg-emerald-700 disabled:opacity-60"
        >
          <Check className="h-4 w-4" />
          {saving
            ? 'Đang lưu...'
            : target.mode === 'new'
              ? target.batchTotal &&
                target.batchIndex &&
                target.batchIndex < target.batchTotal
                ? 'Lưu & Xem ảnh tiếp'
                : 'Lưu & Quét tiếp'
              : 'Lưu thay đổi'}
        </button>
      </div>
    </div>
  );
};
