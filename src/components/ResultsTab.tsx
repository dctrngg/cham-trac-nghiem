import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  BarChart3,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  FileSpreadsheet,
  Search,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import {
  exportGradebookCsv,
  exportGradebookXlsx,
  sanitizeFilename,
  triggerBlobDownload,
} from '../core/excel';
import {
  exportScoresIntoOriginalExcel,
  matchSubmissionForStudent,
} from '../core/gradebookTemplate';
import { computeExamStats, normalizeStt } from '../core/grading';
import { exportAllClassesLookupZip } from '../core/lookupExport';
import type {
  ClassRoom,
  Exam,
  SttMode,
  Submission,
} from '../types/models';
import { QuickReviewModal, type ReviewTarget } from './QuickReviewModal';

interface ResultsTabProps {
  exams: Exam[];
  activeExamId?: string;
  activeClassId?: string;
  submissions: Submission[];
  classes: ClassRoom[];
  sttMode: SttMode;
  onSelectExam: (id: string) => Promise<void>;
  onSelectClass: (id: string) => Promise<void>;
  onUpdateSubmission: (sub: Submission) => Promise<void>;
  onDeleteSubmission: (id: string) => Promise<void>;
  onDeleteSubmissions: (ids: string[]) => Promise<void>;
  onGoToSettings: () => void;
}

export const ResultsTab: React.FC<ResultsTabProps> = ({
  exams,
  activeExamId,
  activeClassId,
  submissions,
  classes,
  sttMode,
  onSelectExam,
  onSelectClass,
  onUpdateSubmission,
  onDeleteSubmission,
  onDeleteSubmissions,
  onGoToSettings,
}) => {
  const selectedExam =
    exams.find((e) => e.id === activeExamId) || exams[0] || null;
  const [classFilter, setClassFilter] = useState<string>(
    activeClassId || 'all',
  );
  const [search, setSearch] = useState('');
  const [onlyFlagged, setOnlyFlagged] = useState(false);
  const [showStats, setShowStats] = useState(false);
  const [editingTarget, setEditingTarget] = useState<ReviewTarget | null>(null);

  // Round-trip SMAS/VnEdu export modal state
  const [showTemplateModal, setShowTemplateModal] = useState(false);
  const [exportClassId, setExportClassId] = useState<string>(
    activeClassId || classes.find((c) => c.sourceFileBuffer)?.id || classes[0]?.id || '',
  );
  const [targetColLetter, setTargetColLetter] = useState<string>('');
  const [customColLetter, setCustomColLetter] = useState<string>('');
  const [overwriteExisting, setOverwriteExisting] = useState(false);
  const [exportStatusMsg, setExportStatusMsg] = useState('');
  const [showMissingList, setShowMissingList] = useState(false);
  const [zipExportProgress, setZipExportProgress] = useState('');
  const [zipExportMsg, setZipExportMsg] = useState('');

  const allExamSubs = useMemo(() => {
    if (!selectedExam) return [];
    return submissions.filter((s) => s.examId === selectedExam.id);
  }, [submissions, selectedExam]);

  const examSubs = useMemo(() => {
    if (!selectedExam) return [];
    return submissions
      .filter((s) => s.examId === selectedExam.id)
      .filter((s) => {
        if (classFilter === 'all') return true;
        const targetCls = classes.find((c) => c.id === classFilter);
        if (!targetCls) return true;
        return (
          s.classId === targetCls.id ||
          (!s.classId &&
            s.className.toLowerCase() === targetCls.name.toLowerCase())
        );
      })
      .sort((a, b) => b.createdAt - a.createdAt);
  }, [submissions, selectedExam, classFilter, classes]);

  const filteredSubs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return examSubs.filter((s) => {
      if (onlyFlagged && s.flags.length === 0) return false;
      if (!q) return true;
      return (
        s.studentName.toLowerCase().includes(q) ||
        s.sbd.toLowerCase().includes(q) ||
        s.examCode.toLowerCase().includes(q) ||
        s.className.toLowerCase().includes(q)
      );
    });
  }, [examSubs, search, onlyFlagged]);

  const stats = useMemo(
    () => (selectedExam ? computeExamStats(selectedExam, examSubs) : null),
    [selectedExam, examSubs],
  );

  const activeClassObj =
    classes.find((c) => c.id === (classFilter !== 'all' ? classFilter : activeClassId)) ||
    (selectedExam ? classes.find((c) => c.id === selectedExam.classId) : undefined);

  const templateClasses = useMemo(
    () => classes.filter((c) => Boolean(c.sourceFileBuffer)),
    [classes],
  );

  const selectedExportClass =
    templateClasses.find((c) => c.id === exportClassId) || templateClasses[0];

  const effectiveTargetCol =
    (targetColLetter === '__custom__' ? customColLetter : targetColLetter) ||
    selectedExportClass?.defaultScoreCol ||
    selectedExportClass?.scoreColumns?.[0]?.colLetter ||
    'I';

  const previewMatchStats = useMemo(() => {
    if (!selectedExportClass || !selectedExam) {
      return { matched: 0, total: 0, missing: [] as ClassRoom['students'] };
    }
    const allExamSubs = submissions.filter((s) => s.examId === selectedExam.id);
    const missing: ClassRoom['students'] = [];
    let matched = 0;

    for (const st of selectedExportClass.students) {
      const hit = matchSubmissionForStudent(st, selectedExportClass, allExamSubs);
      if (hit) matched++;
      else missing.push(st);
    }
    return { matched, total: selectedExportClass.students.length, missing };
  }, [selectedExportClass, selectedExam, submissions]);

  const duplicateSttCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const s of examSubs) {
      const stt = normalizeStt(s.sbd);
      if (stt === null) continue;
      const key = `${s.classId || s.className.trim().toLowerCase() || 'none'}::${stt}`;
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    return counts;
  }, [examSubs]);

  const duplicateSttGroupCount = useMemo(() => {
    let groups = 0;
    duplicateSttCounts.forEach((n) => {
      if (n > 1) groups++;
    });
    return groups;
  }, [duplicateSttCounts]);

  const openTemplateExport = () => {
    const preferred =
      (classFilter !== 'all'
        ? templateClasses.find((c) => c.id === classFilter)
        : undefined) ||
      templateClasses.find((c) => c.id === activeClassId) ||
      templateClasses[0];

    if (!preferred) {
      if (
        window.confirm(
          'Chưa có file Excel bảng điểm gốc (SMAS / VnEdu). Bạn có muốn sang mục Lớp & Cài đặt để tải file lên không?',
        )
      ) {
        onGoToSettings();
      }
      return;
    }

    setExportClassId(preferred.id);
    setTargetColLetter(
      preferred.defaultScoreCol || preferred.scoreColumns?.[0]?.colLetter || 'I',
    );
    setExportStatusMsg('');
    setShowMissingList(false);
    setShowTemplateModal(true);
  };

  const handleRunTemplateExport = async () => {
    if (!selectedExportClass || !selectedExam) return;
    setExportStatusMsg('');
    try {
      const allExamSubs = submissions.filter((s) => s.examId === selectedExam.id);
      const res = await exportScoresIntoOriginalExcel(
        selectedExportClass,
        allExamSubs,
        effectiveTargetCol,
        { overwriteExisting },
      );
      triggerBlobDownload(res.blob, res.filename);
      setExportStatusMsg(
        `Đã xuất file ${res.filename}: điền ${res.filledCount}/${res.totalStudents} HS` +
          (res.skippedExistingCount > 0
            ? ` (giữ nguyên ${res.skippedExistingCount} ô đã có điểm)`
            : '') +
          (res.usedFallbackXls ? ' (chuyển từ .xls sang .xlsx)' : ''),
      );
    } catch (err) {
      setExportStatusMsg(
        err instanceof Error ? err.message : 'Lỗi xuất file Excel gốc.',
      );
    }
  };

  const handleExportAllClassesZip = async () => {
    if (!selectedExam || allExamSubs.length === 0 || zipExportProgress) return;
    setZipExportMsg('');
    setZipExportProgress(`Đang chuẩn bị ${allExamSubs.length} bài...`);
    try {
      const res = await exportAllClassesLookupZip(
        selectedExam,
        classes,
        allExamSubs,
        (done, total) => {
          setZipExportProgress(`Đang đóng gói ${done}/${total} bài...`);
        },
      );
      triggerBlobDownload(res.blob, res.filename);
      setZipExportMsg(
        `Đã tải ${res.filename}: ${res.totalRecords} bài (${res.totalImages} ảnh) thuộc ${res.classCount} lớp.`,
      );
    } catch (err) {
      setZipExportMsg(
        err instanceof Error ? err.message : 'Lỗi đóng gói file tra cứu .zip.',
      );
    } finally {
      setZipExportProgress('');
    }
  };

  if (!selectedExam) {
    return (
      <div className="p-6 text-center text-sm text-slate-500 pb-24">
        Chưa có kỳ thi nào. Hãy tạo kỳ thi và chấm bài để xem bảng điểm.
      </div>
    );
  }

  return (
    <div className="space-y-4 pb-24">
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h1 className="text-xl font-bold text-slate-900">Bảng điểm</h1>
          <div className="flex shrink-0 gap-1.5">
            <button
              onClick={() => {
                const blob = exportGradebookXlsx(selectedExam, examSubs);
                triggerBlobDownload(
                  blob,
                  `${sanitizeFilename(selectedExam.name)}.xlsx`,
                );
              }}
              disabled={examSubs.length === 0}
              className="flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700 disabled:opacity-40"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600" /> Excel mới
            </button>
            <button
              onClick={() => {
                const blob = exportGradebookCsv(selectedExam, examSubs);
                triggerBlobDownload(
                  blob,
                  `${sanitizeFilename(selectedExam.name)}.csv`,
                );
              }}
              disabled={examSubs.length === 0}
              className="flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700 disabled:opacity-40"
            >
              <Download className="h-3.5 w-3.5" /> CSV
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <select
            value={selectedExam.id}
            onChange={(e) => onSelectExam(e.target.value)}
            className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs font-bold text-slate-800"
          >
            {exams.map((ex) => (
              <option key={ex.id} value={ex.id}>
                {ex.name}
              </option>
            ))}
          </select>

          <select
            value={classFilter}
            onChange={(e) => {
              const val = e.target.value;
              setClassFilter(val);
              if (val !== 'all') onSelectClass(val);
            }}
            className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs font-bold text-slate-800"
          >
            <option value="all">Tất cả lớp</option>
            {classes.map((c) => (
              <option key={c.id} value={c.id}>
                Lớp {c.name} ({c.students.length} HS)
              </option>
            ))}
          </select>
        </div>

        {/* Prominent Round-trip Export Button */}
        <button
          onClick={openTemplateExport}
          className="flex w-full items-center justify-center gap-2 rounded-2xl bg-emerald-600 px-4 py-3 text-sm font-bold text-white shadow-xs active:bg-emerald-700"
        >
          <UploadCloud className="h-4 w-4" />
          Xuất vào file Excel gốc (SMAS / VnEdu)
        </button>

        {/* 1-File All-Classes Lookup Zip Export */}
        <button
          onClick={handleExportAllClassesZip}
          disabled={allExamSubs.length === 0 || Boolean(zipExportProgress)}
          className="flex w-full items-center justify-center gap-2 rounded-2xl border border-slate-800 bg-slate-900 px-4 py-2.5 text-xs font-bold text-white shadow-xs active:bg-slate-800 disabled:opacity-40"
        >
          <Archive className="h-4 w-4" />
          {zipExportProgress ||
            `Tải gói tra cứu tất cả các lớp (.zip) — ${allExamSubs.length} bài`}
        </button>

        {zipExportMsg && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">
            {zipExportMsg}
          </div>
        )}
      </div>

      {/* Summary Cards */}
      {stats && (
        <div className="grid grid-cols-4 gap-2">
          <div className="rounded-2xl border border-slate-200 bg-white p-2.5 text-center">
            <div className="text-[11px] font-medium text-slate-500">Số bài</div>
            <div className="text-lg font-extrabold text-slate-900">
              {stats.count}
            </div>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-2.5 text-center">
            <div className="text-[11px] font-medium text-slate-500">Điểm TB</div>
            <div className="text-lg font-extrabold text-emerald-600">
              {stats.average}
            </div>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-2.5 text-center">
            <div className="text-[11px] font-medium text-slate-500">Cao nhất</div>
            <div className="text-lg font-extrabold text-slate-900">
              {stats.max}
            </div>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-2.5 text-center">
            <div className="text-[11px] font-medium text-slate-500">Thấp nhất</div>
            <div className="text-lg font-extrabold text-rose-600">
              {stats.min}
            </div>
          </div>
        </div>
      )}

      {/* Expandable Histogram & Question Accuracy */}
      {stats && stats.count > 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
          <button
            onClick={() => setShowStats(!showStats)}
            className="flex w-full items-center justify-between px-4 py-2.5 text-xs font-bold text-slate-800"
          >
            <span className="flex items-center gap-1.5">
              <BarChart3 className="h-4 w-4 text-emerald-600" />
              Phổ điểm & Tỷ lệ đúng từng câu
            </span>
            {showStats ? (
              <ChevronUp className="h-4 w-4 text-slate-500" />
            ) : (
              <ChevronDown className="h-4 w-4 text-slate-500" />
            )}
          </button>

          {showStats && (
            <div className="border-t border-slate-100 p-3.5 space-y-4">
              <div className="space-y-1.5">
                <div className="text-[11px] font-bold uppercase text-slate-500">
                  Phổ điểm
                </div>
                {stats.buckets.map((b) => {
                  const pct =
                    stats.count > 0 ? Math.round((b.count / stats.count) * 100) : 0;
                  return (
                    <div key={b.label} className="flex items-center gap-2 text-xs">
                      <span className="w-16 font-semibold text-slate-700">
                        {b.label}
                      </span>
                      <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-slate-100">
                        <div
                          className="h-full rounded-full bg-emerald-500"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <span className="w-12 text-right font-mono text-[11px] text-slate-600">
                        {b.count} ({pct}%)
                      </span>
                    </div>
                  );
                })}
              </div>

              {stats.questionStats.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-bold uppercase text-slate-500">
                    Tỷ lệ làm đúng từng câu (sắp xếp câu sai nhiều nhất trước)
                  </div>
                  <div className="grid max-h-48 grid-cols-2 gap-1.5 overflow-y-auto">
                    {[...stats.questionStats]
                      .sort((a, b) => a.accuracyPct - b.accuracyPct)
                      .map((qs) => (
                        <div
                          key={qs.id}
                          className="flex items-center justify-between rounded-lg bg-slate-50 px-2.5 py-1.5 text-[11px]"
                        >
                          <span className="font-semibold text-slate-700">
                            {qs.label}
                          </span>
                          <span
                            className={`font-bold ${
                              qs.accuracyPct < 50
                                ? 'text-rose-600'
                                : 'text-emerald-700'
                            }`}
                          >
                            {qs.accuracyPct}% ({qs.correctCount}/{qs.totalGraded})
                          </span>
                        </div>
                      ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Search & Filter */}
      <div className="flex gap-2">
        <div className="flex flex-1 items-center gap-2 rounded-xl border border-slate-300 bg-white px-3 py-2">
          <Search className="h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm tên, STT, mã đề..."
            className="w-full text-xs focus:outline-none"
          />
        </div>
        <button
          onClick={() => setOnlyFlagged(!onlyFlagged)}
          className={`flex shrink-0 items-center gap-1 rounded-xl border px-3 py-2 text-xs font-bold ${
            onlyFlagged
              ? 'border-amber-400 bg-amber-50 text-amber-800'
              : 'border-slate-300 bg-white text-slate-600'
          }`}
        >
          <AlertTriangle className="h-3.5 w-3.5" /> Cần xem lại
        </button>
      </div>

      {/* Bulk Delete Bar */}
      {examSubs.length > 0 && (() => {
        const selectedClassName =
          classFilter !== 'all'
            ? classes.find((c) => c.id === classFilter)?.name
            : undefined;
        const label = selectedClassName
          ? `Xóa ${examSubs.length} bài lớp ${selectedClassName}`
          : `Xóa tất cả (${examSubs.length} bài)`;
        const confirmMsg = selectedClassName
          ? `Xóa ${examSubs.length} bài đã chấm của lớp ${selectedClassName}?\n\nDanh sách lớp và bộ đáp án vẫn được giữ nguyên.`
          : `Xóa tất cả ${examSubs.length} bài đã chấm trong kỳ thi này?\n\nDanh sách lớp và bộ đáp án vẫn được giữ nguyên.`;
        return (
          <div className="flex justify-end">
            <button
              onClick={async () => {
                if (window.confirm(confirmMsg)) {
                  await onDeleteSubmissions(examSubs.map((s) => s.id));
                }
              }}
              className="flex items-center gap-1.5 rounded-xl border border-rose-300 bg-rose-50 px-3 py-1.5 text-xs font-bold text-rose-700 active:bg-rose-100"
            >
              <Trash2 className="h-3.5 w-3.5" /> {label}
            </button>
          </div>
        );
      })()}

      {duplicateSttGroupCount > 0 && (
        <div className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <span>
            Phát hiện <strong>{duplicateSttGroupCount} STT</strong> bị quét trùng — bấm vào từng bài để xóa bớt bản cũ (khi xuất Excel hệ thống luôn lấy bài chấm mới nhất).
          </span>
        </div>
      )}

      {/* Submissions List */}
      <div className="space-y-2">
        {filteredSubs.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-xs text-slate-500">
            {examSubs.length === 0
              ? 'Chưa có bài chấm nào cho kỳ thi / lớp này.'
              : 'Không tìm thấy bài phù hợp với bộ lọc.'}
          </div>
        ) : (
          filteredSubs.map((sub) => {
            const hasWarning =
              sub.flags.includes('invalid_code') ||
              sub.flags.includes('ambiguous_bubbles');
            const dupStt = normalizeStt(sub.sbd);
            const isDuplicate =
              dupStt !== null &&
              (duplicateSttCounts.get(
                `${sub.classId || sub.className.trim().toLowerCase() || 'none'}::${dupStt}`,
              ) || 0) > 1;
            return (
              <div
                key={sub.id}
                onClick={() =>
                  setEditingTarget({
                    mode: 'edit',
                    submission: sub,
                  })
                }
                className="flex cursor-pointer items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xs active:bg-slate-50"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate text-sm font-bold text-slate-900">
                      {sub.studentName || (sub.sbd ? `STT ${sub.sbd}` : 'Chưa điền tên')}
                    </span>
                    {isDuplicate && (
                      <span className="shrink-0 rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                        Trùng
                      </span>
                    )}
                    {hasWarning && (
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                    )}
                  </div>
                  <div className="mt-0.5 flex flex-wrap gap-2 text-[11px] text-slate-500">
                    {sub.className && <span>Lớp {sub.className}</span>}
                    <span>Mã: <strong>{sub.examCode || '---'}</strong></span>
                    <span>
                      {sttMode === 'left2' ? 'STT' : 'SBD'}: {sub.sbd || 'Trống'}
                    </span>
                    <span>
                      P1: {sub.part1Score}đ • P2: {sub.part2Score}đ
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <span className="rounded-xl bg-emerald-50 px-2.5 py-1 text-base font-extrabold text-emerald-700">
                    {sub.totalScore}
                  </span>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      if (window.confirm('Xóa bài chấm này?')) {
                        onDeleteSubmission(sub.id);
                      }
                    }}
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                    aria-label="Xóa bài"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Round-Trip Export Modal */}
      {showTemplateModal && selectedExportClass && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 sm:items-center">
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-white p-5 pb-safe sm:rounded-3xl space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Điền điểm vào file Excel gốc
                </h2>
                <p className="text-xs text-slate-500">
                  Giữ nguyên tiêu đề, UUID học sinh và công thức TBM để import lại hệ thống
                </p>
              </div>
              <button
                onClick={() => setShowTemplateModal(false)}
                className="rounded-full p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {templateClasses.length > 1 && (
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Chọn lớp cần xuất
                </label>
                <select
                  value={selectedExportClass.id}
                  onChange={(e) => {
                    const cls = templateClasses.find(
                      (c) => c.id === e.target.value,
                    );
                    setExportClassId(e.target.value);
                    if (cls) {
                      setTargetColLetter(
                        cls.defaultScoreCol || cls.scoreColumns?.[0]?.colLetter || 'I',
                      );
                    }
                    setExportStatusMsg('');
                  }}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-bold"
                >
                  {templateClasses.map((c) => (
                    <option key={c.id} value={c.id}>
                      Lớp {c.name} ({c.sourceSheetName || c.sourceFileName})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="rounded-xl bg-slate-50 p-3 text-xs text-slate-700 space-y-1">
              <div>
                <strong>File gốc:</strong> {selectedExportClass.sourceFileName}
              </div>
              <div>
                <strong>Sheet:</strong> {selectedExportClass.sourceSheetName}
                {selectedExportClass.isSmasFormat && (
                  <span className="ml-2 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                    Chuẩn SMAS
                  </span>
                )}
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Chọn cột điểm đích để điền
              </label>
              <select
                value={targetColLetter || selectedExportClass.defaultScoreCol || 'I'}
                onChange={(e) => setTargetColLetter(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm font-bold text-slate-900"
              >
                {(selectedExportClass.scoreColumns || []).map((col) => (
                  <option key={col.colLetter} value={col.colLetter}>
                    Cột {col.colLetter} — {col.label}
                  </option>
                ))}
                <option value="__custom__">Nhập tên cột khác (A, B, ...)</option>
              </select>

              {targetColLetter === '__custom__' && (
                <input
                  type="text"
                  value={customColLetter}
                  onChange={(e) => setCustomColLetter(e.target.value.toUpperCase())}
                  placeholder="VD: I hoặc H"
                  className="mt-2 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-bold uppercase"
                />
              )}
            </div>

            <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
              <input
                type="checkbox"
                checked={overwriteExisting}
                onChange={(e) => setOverwriteExisting(e.target.checked)}
                className="h-4 w-4 rounded accent-emerald-600"
              />
              Ghi đè điểm nếu ô trong file gốc đã có số sẵn
            </label>

            {/* Matching summary */}
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2">
              <div className="flex items-center justify-between text-xs font-bold text-slate-800">
                <span>
                  Đã khớp: {previewMatchStats.matched}/{previewMatchStats.total} học sinh
                </span>
                {previewMatchStats.missing.length > 0 && (
                  <button
                    onClick={() => setShowMissingList(!showMissingList)}
                    className="text-amber-700 underline"
                  >
                    {showMissingList
                      ? 'Ẩn danh sách thiếu'
                      : `Còn ${previewMatchStats.missing.length} HS chưa chấm`}
                  </button>
                )}
              </div>

              {showMissingList && previewMatchStats.missing.length > 0 && (
                <div className="max-h-32 overflow-y-auto space-y-1 border-t border-slate-200 pt-2 text-[11px] text-slate-600">
                  {previewMatchStats.missing.map((st, idx) => (
                    <div key={idx}>
                      STT {st.stt ?? '?'} — {st.name}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {exportStatusMsg && (
              <div className="flex items-start gap-1.5 rounded-xl bg-emerald-50 p-3 text-xs font-semibold text-emerald-800">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{exportStatusMsg}</span>
              </div>
            )}

            <button
              onClick={handleRunTemplateExport}
              disabled={previewMatchStats.matched === 0}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 py-3 text-sm font-bold text-white shadow-sm active:bg-emerald-700 disabled:opacity-40"
            >
              <Download className="h-4 w-4" />
              Tải file Excel để import hệ thống
            </button>
          </div>
        </div>
      )}

      {editingTarget && (
        <QuickReviewModal
          target={editingTarget}
          exam={selectedExam}
          classRoom={
            classes.find((c) => c.id === editingTarget.submission.classId) ||
            activeClassObj
          }
          classes={classes}
          sttMode={sttMode}
          onGoToSettings={onGoToSettings}
          onSave={async (updated) => {
            await onUpdateSubmission(updated);
            setEditingTarget(null);
          }}
          onCancel={() => setEditingTarget(null)}
        />
      )}
    </div>
  );
};
