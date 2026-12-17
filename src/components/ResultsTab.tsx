import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  ChevronDown,
  ChevronUp,
  Download,
  FileSpreadsheet,
  Search,
  Trash2,
} from 'lucide-react';
import {
  exportGradebookCsv,
  exportGradebookXlsx,
  sanitizeFilename,
  triggerBlobDownload,
} from '../core/excel';
import { computeExamStats } from '../core/grading';
import type { ClassRoom, Exam, Submission } from '../types/models';
import { QuickReviewModal, type ReviewTarget } from './QuickReviewModal';

interface ResultsTabProps {
  exams: Exam[];
  activeExamId?: string;
  submissions: Submission[];
  classes: ClassRoom[];
  onSelectExam: (id: string) => Promise<void>;
  onUpdateSubmission: (sub: Submission) => Promise<void>;
  onDeleteSubmission: (id: string) => Promise<void>;
}

export const ResultsTab: React.FC<ResultsTabProps> = ({
  exams,
  activeExamId,
  submissions,
  classes,
  onSelectExam,
  onUpdateSubmission,
  onDeleteSubmission,
}) => {
  const selectedExam =
    exams.find((e) => e.id === activeExamId) || exams[0] || null;
  const [search, setSearch] = useState('');
  const [onlyFlagged, setOnlyFlagged] = useState(false);
  const [showStats, setShowStats] = useState(false);
  const [editingTarget, setEditingTarget] = useState<ReviewTarget | null>(null);

  const examSubs = useMemo(() => {
    if (!selectedExam) return [];
    return submissions
      .filter((s) => s.examId === selectedExam.id)
      .sort((a, b) => b.createdAt - a.createdAt);
  }, [submissions, selectedExam]);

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

  const linkedClass = selectedExam
    ? classes.find((c) => c.id === selectedExam.classId)
    : undefined;

  if (!selectedExam) {
    return (
      <div className="p-6 text-center text-sm text-slate-500 pb-24">
        Chưa có kỳ thi nào. Hãy tạo kỳ thi và chấm bài để xem bảng điểm.
      </div>
    );
  }

  return (
    <div className="space-y-4 pb-24">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-bold text-slate-900">Bảng điểm</h1>
          <select
            value={selectedExam.id}
            onChange={(e) => onSelectExam(e.target.value)}
            className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-800"
          >
            {exams.map((ex) => (
              <option key={ex.id} value={ex.id}>
                {ex.name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex shrink-0 gap-1.5 self-end">
          <button
            onClick={() => {
              const blob = exportGradebookXlsx(selectedExam, examSubs);
              triggerBlobDownload(
                blob,
                `${sanitizeFilename(selectedExam.name)}.xlsx`,
              );
            }}
            disabled={examSubs.length === 0}
            className="flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-bold text-white disabled:opacity-40"
          >
            <FileSpreadsheet className="h-4 w-4" /> Excel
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
            className="flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs font-bold text-slate-700 disabled:opacity-40"
          >
            <Download className="h-4 w-4" /> CSV
          </button>
        </div>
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
            placeholder="Tìm tên, SBD, mã đề..."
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

      {/* Submissions List */}
      <div className="space-y-2">
        {filteredSubs.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-xs text-slate-500">
            {examSubs.length === 0
              ? 'Chưa có bài chấm nào cho kỳ thi này.'
              : 'Không tìm thấy bài phù hợp với bộ lọc.'}
          </div>
        ) : (
          filteredSubs.map((sub) => {
            const hasWarning =
              sub.flags.includes('invalid_code') ||
              sub.flags.includes('ambiguous_bubbles');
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
                      {sub.studentName || (sub.sbd ? `SBD ${sub.sbd}` : 'Chưa điền tên')}
                    </span>
                    {hasWarning && (
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                    )}
                  </div>
                  <div className="mt-0.5 flex flex-wrap gap-2 text-[11px] text-slate-500">
                    <span>Mã đề: <strong>{sub.examCode || '---'}</strong></span>
                    <span>SBD: {sub.sbd || 'Trống'}</span>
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

      {editingTarget && (
        <QuickReviewModal
          target={editingTarget}
          exam={selectedExam}
          classRoom={linkedClass}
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
