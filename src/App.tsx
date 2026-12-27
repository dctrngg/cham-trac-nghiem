import React, { useCallback, useEffect, useState } from 'react';
import { BarChart2, BookOpen, Camera, Settings } from 'lucide-react';
import { ExamsTab } from './components/ExamsTab';
import { ResultsTab } from './components/ResultsTab';
import { ScannerTab } from './components/ScannerTab';
import { SettingsTab } from './components/SettingsTab';
import {
  BUNDLE_KEY_STORAGE_KEY,
  extractKeyFromUrlOrText,
  loadBundledClassesWithKey,
} from './core/encryptedBundle';
import { gradeSubmission } from './core/grading';
import { createHk1Tin10Exam, HK1_TIN10_EXAM_ID } from './core/hk1Preset';
import {
  db,
  getOmrSettings,
  requestPersistentStorage,
  saveOmrSettings,
} from './db/database';
import {
  DEFAULT_OMR_SETTINGS,
  type ClassRoom,
  type Exam,
  type OmrSettings,
  type Submission,
} from './types/models';

type TabId = 'scan' | 'exams' | 'results' | 'settings';

function safeLocalStorageGet(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeLocalStorageSet(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Ignore storage restriction errors in Private Mode / WebViews
  }
}

export const App: React.FC = () => {
  const [tab, setTab] = useState<TabId>('exams');
  const [loaded, setLoaded] = useState(false);
  const [exams, setExams] = useState<Exam[]>([]);
  const [classes, setClasses] = useState<ClassRoom[]>([]);
  const [submissions, setSubmissions] = useState<Submission[]>([]);
  const [settings, setSettings] = useState<OmrSettings>(DEFAULT_OMR_SETTINGS);

  const loadAll = useCallback(async () => {
    const [exList, clsListRaw, subList, st] = await Promise.all([
      db.exams.orderBy('updatedAt').reverse().toArray(),
      db.classes.toArray(),
      db.submissions.orderBy('createdAt').reverse().toArray(),
      getOmrSettings(),
    ]);
    const clsList = [...clsListRaw].sort((a, b) =>
      a.name.localeCompare(b.name, 'vi', { numeric: true }),
    );
    setExams(exList);
    setClasses(clsList);
    setSubmissions(subList);
    setSettings(st);
    return { exList, st };
  }, []);

  const tryLoadBundleFromUrlOrStorage = useCallback(async () => {
    const [stBefore, clsBefore] = await Promise.all([
      getOmrSettings(),
      db.classes.toArray(),
    ]);

    let activeClsId = stBefore.activeClassId;
    const urlKey = extractKeyFromUrlOrText(window.location.href);
    const savedKey = safeLocalStorageGet(BUNDLE_KEY_STORAGE_KEY);
    const bundleKey = urlKey || savedKey;

    if (bundleKey) {
      safeLocalStorageSet(BUNDLE_KEY_STORAGE_KEY, bundleKey);
      const hasBundledClasses = clsBefore.some((c) =>
        c.id.startsWith('cls_smas_'),
      );
      if (!hasBundledClasses) {
        try {
          const bundled = await loadBundledClassesWithKey(bundleKey);
          if (bundled.length > 0) {
            await db.classes.bulkPut(bundled);
            if (!activeClsId) {
              activeClsId = bundled[0].id;
              await saveOmrSettings({ activeClassId: activeClsId });
            }
            return { activeClsId, loadedNewClasses: true };
          }
        } catch {
          // Silently ignore if bundle key invalid or offline before cached
        }
      }
    }
    return { activeClsId, loadedNewClasses: false };
  }, []);

  useEffect(() => {
    requestPersistentStorage();
    (async () => {
      const seedFlag = 'seeded_hk1_tin10_2026';
      const [existingHk1, stBefore, clsBefore] = await Promise.all([
        db.exams.get(HK1_TIN10_EXAM_ID),
        getOmrSettings(),
        db.classes.toArray(),
      ]);

      const { activeClsId } = await tryLoadBundleFromUrlOrStorage();

      if (!existingHk1 && !safeLocalStorageGet(seedFlag)) {
        await db.exams.put(createHk1Tin10Exam(activeClsId || clsBefore[0]?.id));
        safeLocalStorageSet(seedFlag, '1');
        if (!stBefore.activeExamId) {
          await saveOmrSettings({ activeExamId: HK1_TIN10_EXAM_ID });
        }
      }

      const { exList, st } = await loadAll();
      if (exList.length > 0 && (st.activeExamId || exList[0])) {
        setTab('scan');
      } else {
        setTab('exams');
      }
      setLoaded(true);
    })();
  }, [loadAll, tryLoadBundleFromUrlOrStorage]);

  useEffect(() => {
    const onHashChange = async () => {
      const { loadedNewClasses } = await tryLoadBundleFromUrlOrStorage();
      if (loadedNewClasses) {
        await loadAll();
      }
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [loadAll, tryLoadBundleFromUrlOrStorage]);

  const activeExam =
    exams.find((e) => e.id === settings.activeExamId) || exams[0] || null;
  const activeClass =
    classes.find((c) => c.id === settings.activeClassId) ||
    (activeExam ? classes.find((c) => c.id === activeExam.classId) : undefined) ||
    classes[0];

  const handleSelectActiveExam = async (id: string) => {
    const next = await saveOmrSettings({ activeExamId: id });
    setSettings(next);
  };

  const handleSelectActiveClass = async (id: string) => {
    const next = await saveOmrSettings({ activeClassId: id });
    setSettings(next);
  };

  const handleSaveSettings = async (patch: Partial<OmrSettings>) => {
    const next = await saveOmrSettings(patch);
    setSettings(next);
  };

  const handleSaveExam = async (exam: Exam) => {
    await db.exams.put(exam);
    // Automatically re-grade any existing submissions for this exam when answer keys / scoring rules change
    const existingSubs = await db.submissions
      .where('examId')
      .equals(exam.id)
      .toArray();
    if (existingSubs.length > 0) {
      const regraded: Submission[] = existingSubs.map((sub) => {
        const res = gradeSubmission(
          exam,
          sub.examCode,
          sub.part1Answers,
          sub.part2Answers,
          sub.ambiguousItems,
          {
            sbd: sub.sbd,
            manualEdited: sub.flags.includes('manual_edited'),
          },
        );
        return {
          ...sub,
          examCode: res.matchedCode || sub.examCode,
          part1CorrectCount: res.part1CorrectCount,
          part1Score: res.part1Score,
          part2Score: res.part2Score,
          totalScore: res.totalScore,
          flags: res.flags,
        };
      });
      await db.submissions.bulkPut(regraded);
    }
    await loadAll();
  };

  const handleDeleteExam = async (id: string) => {
    await db.transaction('rw', db.exams, db.submissions, async () => {
      await db.exams.delete(id);
      await db.submissions.where('examId').equals(id).delete();
    });
    const { exList } = await loadAll();
    if (settings.activeExamId === id) {
      await handleSelectActiveExam(exList[0]?.id || '');
    }
  };

  const handleSaveSubmission = async (sub: Submission) => {
    try {
      await db.submissions.put(sub);
      const subList = await db.submissions.orderBy('createdAt').reverse().toArray();
      setSubmissions(subList);
    } catch {
      const { annotatedImageBlob: _drop, ...liteSub } = sub;
      try {
        await db.submissions.put(liteSub);
        const subList = await db.submissions.orderBy('createdAt').reverse().toArray();
        setSubmissions(subList);
      } catch {
        setSubmissions((prev) => [liteSub, ...prev.filter((x) => x.id !== liteSub.id)]);
        window.alert(
          'Trình duyệt đang chặn bộ nhớ (VD: mở trong Zalo/Ẩn danh). Điểm tạm lưu trên phiên này — hãy mở bằng Safari/Chrome thường để lưu vĩnh viễn.',
        );
      }
    }
  };

  const handleDeleteSubmission = async (id: string) => {
    await db.submissions.delete(id);
    setSubmissions((prev) => prev.filter((s) => s.id !== id));
  };

  const handleDeleteSubmissions = async (ids: string[]) => {
    if (ids.length === 0) return;
    await db.submissions.bulkDelete(ids);
    const idSet = new Set(ids);
    setSubmissions((prev) => prev.filter((s) => !idSet.has(s.id)));
  };

  const handleClearAllSubmissions = async () => {
    await db.submissions.clear();
    setSubmissions([]);
  };

  const handleSaveClasses = async (clsList: ClassRoom[]) => {
    if (clsList.length === 0) return;
    await db.classes.bulkPut(clsList);
    const allRaw = await db.classes.toArray();
    const all = [...allRaw].sort((a, b) =>
      a.name.localeCompare(b.name, 'vi', { numeric: true }),
    );
    setClasses(all);
    if (!settings.activeClassId || !all.some((c) => c.id === settings.activeClassId)) {
      await handleSelectActiveClass(all[0].id);
    }
  };

  const handleDeleteClass = async (id: string) => {
    await db.classes.delete(id);
    setClasses((prev) => prev.filter((c) => c.id !== id));
    if (settings.activeClassId === id) {
      await handleSelectActiveClass('');
    }
  };

  if (!loaded) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-slate-50 text-sm font-semibold text-slate-500">
        Đang tải dữ liệu...
      </div>
    );
  }

  return (
    <div className="min-h-dvh bg-slate-50 text-slate-900">
      {tab === 'scan' ? (
        <ScannerTab
          exams={exams}
          activeExam={activeExam}
          classes={classes}
          classRoom={activeClass}
          submissions={submissions}
          settings={settings}
          onSelectExam={handleSelectActiveExam}
          onSelectClass={handleSelectActiveClass}
          onSaveSettings={handleSaveSettings}
          onSaveSubmission={handleSaveSubmission}
          onGoToExams={() => setTab('exams')}
          onGoToSettings={() => setTab('settings')}
        />
      ) : (
        <main className="mx-auto max-w-xl px-4 pt-4 pt-safe">
          {tab === 'exams' && (
            <ExamsTab
              exams={exams}
              classes={classes}
              activeExamId={activeExam?.id}
              onSelectActiveExam={handleSelectActiveExam}
              onSaveExam={handleSaveExam}
              onDeleteExam={handleDeleteExam}
            />
          )}
          {tab === 'results' && (
            <ResultsTab
              exams={exams}
              activeExamId={activeExam?.id}
              activeClassId={activeClass?.id}
              submissions={submissions}
              classes={classes}
              sttMode={settings.sttMode}
              onSelectExam={handleSelectActiveExam}
              onSelectClass={handleSelectActiveClass}
              onUpdateSubmission={handleSaveSubmission}
              onDeleteSubmission={handleDeleteSubmission}
              onDeleteSubmissions={handleDeleteSubmissions}
              onGoToSettings={() => setTab('settings')}
            />
          )}
          {tab === 'settings' && (
            <SettingsTab
              classes={classes}
              settings={settings}
              totalSubmissions={submissions.length}
              onSaveClasses={handleSaveClasses}
              onDeleteClass={handleDeleteClass}
              onSaveSettings={handleSaveSettings}
              onClearAllSubmissions={handleClearAllSubmissions}
              onReloadAll={async () => {
                await loadAll();
              }}
            />
          )}
        </main>
      )}

      {/* Mobile Bottom Navigation */}
      <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white/95 backdrop-blur pb-safe">
        <div className="mx-auto grid max-w-xl grid-cols-4">
          {(
            [
              { id: 'scan', label: 'Chấm bài', icon: Camera },
              { id: 'exams', label: 'Kỳ thi', icon: BookOpen },
              { id: 'results', label: 'Bảng điểm', icon: BarChart2 },
              { id: 'settings', label: 'Lớp & CĐ', icon: Settings },
            ] as const
          ).map(({ id, label, icon: Icon }) => {
            const active = tab === id;
            return (
              <button
                key={id}
                onClick={() => setTab(id)}
                className={`flex flex-col items-center justify-center gap-0.5 py-2 text-[11px] font-bold transition ${
                  active ? 'text-emerald-600' : 'text-slate-500'
                }`}
              >
                <Icon className={`h-5 w-5 ${active ? 'stroke-[2.4]' : ''}`} />
                <span>{label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
};

export default App;
