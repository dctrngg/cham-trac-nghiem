import React, { useState } from 'react';
import {
  CheckCircle2,
  Database,
  Download,
  FileCheck2,
  Plus,
  Sliders,
  Trash2,
  Upload,
  Users,
} from 'lucide-react';
import { parseRosterFile, triggerBlobDownload } from '../core/excel';
import { exportFullBackupJson, importFullBackupJson } from '../db/database';
import { loadFileToRgba } from '../omr/imageLoader';
import { processSheetImage } from '../omr/reader';
import type { ClassRoom, OmrSettings } from '../types/models';

interface SettingsTabProps {
  classes: ClassRoom[];
  settings: OmrSettings;
  totalSubmissions: number;
  onSaveClass: (cls: ClassRoom) => Promise<void>;
  onDeleteClass: (id: string) => Promise<void>;
  onSaveSettings: (patch: Partial<OmrSettings>) => Promise<void>;
  onReloadAll: () => Promise<void>;
}

export const SettingsTab: React.FC<SettingsTabProps> = ({
  classes,
  settings,
  totalSubmissions,
  onSaveClass,
  onDeleteClass,
  onSaveSettings,
  onReloadAll,
}) => {
  const [newClassName, setNewClassName] = useState('');
  const [diagResult, setDiagResult] = useState('');
  const [backupMsg, setBackupMsg] = useState('');

  const handleImportRoster = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const buf = await file.arrayBuffer();
      const students = parseRosterFile(buf);
      if (students.length === 0) {
        alert('Không đọc được học sinh nào từ file Excel/CSV.');
        return;
      }
      const clsName =
        newClassName.trim() ||
        file.name.replace(/\.(xlsx|xls|csv)$/i, '') ||
        'Lớp mới';
      await onSaveClass({
        id: `cls_${Date.now()}`,
        name: clsName,
        createdAt: Date.now(),
        students,
      });
      setNewClassName('');
    } catch {
      alert('Lỗi đọc file danh sách lớp.');
    }
  };

  const handleRunDiagnostic = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      setDiagResult('Đang kiểm tra khung v31.0...');
      const rgba = await loadFileToRgba(file);
      const res = processSheetImage(rgba.data, rgba.width, rgba.height, {
        part1Count: 24,
        part2Count: 4,
        fillThreshold: settings.fillThreshold,
        ambiguityMargin: settings.ambiguityMargin,
        offsetX: settings.offsetX,
        offsetY: settings.offsetY,
      });
      if (!res.success) {
        setDiagResult(`Thất bại: ${res.error}`);
      } else {
        const snapped = res.anchorDebug.filter((a) => a.found).length;
        setDiagResult(
          `OK! Khóa ${snapped}/${res.anchorDebug.length} mốc • Mã đề: ${res.examCode || 'trống'} • SBD: ${res.sbd || 'trống'} • Nghi ngờ: ${res.ambiguousItems.length} ô`,
        );
      }
    } catch {
      setDiagResult('Không đọc được ảnh kiểm tra.');
    }
  };

  const handleBackup = async () => {
    const json = await exportFullBackupJson();
    const blob = new Blob([json], { type: 'application/json' });
    const dateStr = new Date().toISOString().slice(0, 10);
    triggerBlobDownload(blob, `backup_cham_thi_${dateStr}.json`);
    setBackupMsg('Đã tải xuống file sao lưu JSON.');
  };

  const handleRestore = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (
      !window.confirm(
        'Khôi phục sẽ ghi đè toàn bộ kỳ thi, danh sách lớp và bài chấm hiện tại. Tiếp tục?',
      )
    ) {
      return;
    }
    try {
      const text = await file.text();
      const summary = await importFullBackupJson(text);
      await onReloadAll();
      setBackupMsg(
        `Đã khôi phục: ${summary.exams} kỳ thi, ${summary.classes} lớp, ${summary.submissions} bài chấm.`,
      );
    } catch (err) {
      alert(err instanceof Error ? err.message : 'File sao lưu lỗi.');
    }
  };

  return (
    <div className="space-y-5 pb-24">
      <div>
        <h1 className="text-xl font-bold text-slate-900">Lớp học & Cài đặt</h1>
        <p className="text-xs text-slate-500">
          Quản lý danh sách học sinh, tinh chỉnh nhận diện và sao lưu offline
        </p>
      </div>

      {/* Class Rosters */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
        <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
          <Users className="h-4 w-4 text-emerald-600" />
          Danh sách lớp (ghép tên theo SBD)
        </div>

        <div className="flex gap-2">
          <input
            type="text"
            value={newClassName}
            onChange={(e) => setNewClassName(e.target.value)}
            placeholder="Tên lớp (VD: 10A15)"
            className="min-w-0 flex-1 rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
          />
          <label className="flex cursor-pointer items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-bold text-white">
            <Plus className="h-4 w-4" /> Import Excel
            <input
              type="file"
              accept=".xlsx,.xls,.csv"
              onChange={handleImportRoster}
              className="hidden"
            />
          </label>
        </div>

        <p className="text-[11px] text-slate-500">
          File Excel gồm các cột: <code>SBD</code>, <code>Họ và tên</code>,{' '}
          <code>Lớp</code>.
        </p>

        {classes.length > 0 && (
          <div className="space-y-2 pt-1">
            {classes.map((cls) => (
              <div
                key={cls.id}
                className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2"
              >
                <div>
                  <div className="text-xs font-bold text-slate-800">
                    {cls.name}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {cls.students.length} học sinh
                  </div>
                </div>
                <button
                  onClick={() => {
                    if (window.confirm(`Xóa lớp "${cls.name}"?`)) {
                      onDeleteClass(cls.id);
                    }
                  }}
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* OMR Calibration */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 space-y-4">
        <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
          <Sliders className="h-4 w-4 text-emerald-600" />
          Tinh chỉnh nhận diện OMR (v31.0)
        </div>

        <div>
          <div className="flex justify-between text-xs font-semibold text-slate-700">
            <span>Ngưỡng tô đậm (thấp = bắt tô nhạt tốt hơn)</span>
            <span className="font-mono">{settings.fillThreshold.toFixed(2)}</span>
          </div>
          <input
            type="range"
            min={0.14}
            max={0.36}
            step={0.01}
            value={settings.fillThreshold}
            onChange={(e) =>
              onSaveSettings({ fillThreshold: Number(e.target.value) })
            }
            className="mt-1 w-full accent-emerald-600"
          />
        </div>

        <div>
          <div className="flex justify-between text-xs font-semibold text-slate-700">
            <span>Biên cảnh báo tô đúp / tẩy bẩn</span>
            <span className="font-mono">
              {settings.ambiguityMargin.toFixed(2)}
            </span>
          </div>
          <input
            type="range"
            min={0.03}
            max={0.16}
            step={0.01}
            value={settings.ambiguityMargin}
            onChange={(e) =>
              onSaveSettings({ ambiguityMargin: Number(e.target.value) })
            }
            className="mt-1 w-full accent-emerald-600"
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <div className="flex justify-between text-xs font-semibold text-slate-700">
              <span>Dịch ngang (X)</span>
              <span className="font-mono">{settings.offsetX}px</span>
            </div>
            <input
              type="range"
              min={-15}
              max={15}
              step={1}
              value={settings.offsetX}
              onChange={(e) =>
                onSaveSettings({ offsetX: Number(e.target.value) })
              }
              className="mt-1 w-full accent-emerald-600"
            />
          </div>
          <div>
            <div className="flex justify-between text-xs font-semibold text-slate-700">
              <span>Dịch dọc (Y)</span>
              <span className="font-mono">{settings.offsetY}px</span>
            </div>
            <input
              type="range"
              min={-15}
              max={15}
              step={1}
              value={settings.offsetY}
              onChange={(e) =>
                onSaveSettings({ offsetY: Number(e.target.value) })
              }
              className="mt-1 w-full accent-emerald-600"
            />
          </div>
        </div>

        <div className="flex flex-wrap gap-2 pt-1">
          <label className="flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-800">
            <FileCheck2 className="h-4 w-4 text-emerald-600" />
            Kiểm tra khung trên 1 ảnh mẫu
            <input
              type="file"
              accept="image/*"
              onChange={handleRunDiagnostic}
              className="hidden"
            />
          </label>
          <button
            onClick={() =>
              onSaveSettings({
                fillThreshold: 0.21,
                ambiguityMargin: 0.08,
                offsetX: 0,
                offsetY: 0,
              })
            }
            className="rounded-xl px-3 py-2 text-xs font-semibold text-slate-500 underline"
          >
            Khôi phục mặc định
          </button>
        </div>

        {diagResult && (
          <div className="rounded-xl bg-slate-100 px-3 py-2 text-xs font-medium text-slate-800">
            {diagResult}
          </div>
        )}
      </section>

      {/* Storage & Backup */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
        <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
          <Database className="h-4 w-4 text-emerald-600" />
          Lưu trữ offline & Sao lưu ({totalSubmissions} bài đã chấm)
        </div>

        <div className="rounded-xl bg-amber-50 p-3 text-xs text-amber-900">
          <strong>Mẹo cho iPhone Safari:</strong> Hãy bấm nút{' '}
          <strong>Chia sẻ (Share) → Thêm vào Màn hình chính</strong> để dùng như app riêng, chạy offline trong phòng thi và tránh Safari tự dọn bộ nhớ tạm.
        </div>

        <div className="flex gap-2">
          <button
            onClick={handleBackup}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-slate-900 py-2.5 text-xs font-bold text-white"
          >
            <Download className="h-4 w-4" /> Sao lưu (.json)
          </button>
          <label className="flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white py-2.5 text-xs font-bold text-slate-700">
            <Upload className="h-4 w-4" /> Khôi phục
            <input
              type="file"
              accept=".json"
              onChange={handleRestore}
              className="hidden"
            />
          </label>
        </div>

        {backupMsg && (
          <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
            <CheckCircle2 className="h-4 w-4" /> {backupMsg}
          </div>
        )}
      </section>
    </div>
  );
};
