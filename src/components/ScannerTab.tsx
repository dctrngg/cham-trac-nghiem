import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  Image as ImageIcon,
  Loader2,
  RefreshCw,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import { gradeSubmission, normalizeStt, resolveAnswerKey } from '../core/grading';
import { detectSheetQuad, refineQuadOnRgba } from '../omr/fiducials';
import { loadFileToRgba } from '../omr/imageLoader';
import { processSheetImage } from '../omr/reader';
import { renderAnnotatedSheet } from '../omr/renderer';
import type { Quad } from '../omr/types';
import type {
  ClassRoom,
  Exam,
  OmrSettings,
  Submission,
} from '../types/models';
import { QuickReviewModal, type ReviewTarget } from './QuickReviewModal';

interface ScannerTabProps {
  exams: Exam[];
  activeExam: Exam | null;
  classes: ClassRoom[];
  classRoom?: ClassRoom;
  submissions: Submission[];
  settings: OmrSettings;
  onSelectExam: (id: string) => Promise<void>;
  onSelectClass: (id: string) => Promise<void>;
  onSaveSettings: (patch: Partial<OmrSettings>) => Promise<void>;
  onSaveSubmission: (sub: Submission) => Promise<void>;
  onGoToExams: () => void;
  onGoToSettings: () => void;
}

function playBeep() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = 880;
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.12);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.13);
    setTimeout(() => {
      ctx.close().catch(() => {});
    }, 250);
  } catch {
    // Ignore audio errors
  }
}

export const ScannerTab: React.FC<ScannerTabProps> = ({
  exams,
  activeExam,
  classes,
  classRoom,
  submissions,
  settings,
  onSelectExam,
  onSelectClass,
  onSaveSettings,
  onSaveSubmission,
  onGoToExams,
  onGoToSettings,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const detectCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const stableCountRef = useRef(0);
  const lastQuadRef = useRef<Quad | null>(null);
  const lastLockMetaRef = useRef<{ quad: Quad; dw: number; dh: number; ts: number } | null>(null);
  const missCountRef = useRef(0);
  const busyRef = useRef(false);

  const [cameraState, setCameraState] = useState<
    'starting' | 'active' | 'denied' | 'unavailable'
  >('starting');
  const [cameraError, setCameraError] = useState('');
  const [cornerLocked, setCornerLocked] = useState(false);
  const [processingMsg, setProcessingMsg] = useState('');
  const [scanError, setScanError] = useState('');
  const [reviewQueue, setReviewQueue] = useState<ReviewTarget[]>([]);
  const [batchTotal, setBatchTotal] = useState(0);
  const [batchDone, setBatchDone] = useState(0);

  const isReviewOpen = reviewQueue.length > 0;

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  }, []);

  const startCamera = useCallback(async () => {
    setCameraError('');
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraState('unavailable');
      setCameraError(
        window.isSecureContext
          ? 'Trình duyệt không hỗ trợ camera trực tiếp.'
          : 'iPhone Safari yêu cầu HTTPS để mở camera trực tiếp. Hãy dùng nút chụp ảnh / chọn ảnh bên dưới hoặc deploy lên HTTPS.',
      );
      return;
    }
    setCameraState('starting');
    try {
      stopCamera();
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1920 },
          height: { ideal: 1080 },
        },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCameraState('active');
    } catch (err) {
      setCameraState('denied');
      setCameraError(
        err instanceof Error && err.name === 'NotAllowedError'
          ? 'Bạn đã từ chối quyền Camera. Hãy cấp quyền Camera trong Cài đặt Safari hoặc dùng nút Chọn/Chụp ảnh.'
          : 'Không mở được camera sau. Bạn vẫn có thể bấm nút Chụp / Chọn ảnh từ thư viện.',
      );
    }
  }, [stopCamera]);

  useEffect(() => {
    startCamera();
    return () => stopCamera();
  }, [startCamera, stopCamera]);

  const gradeAndBuildTarget = useCallback(
    async (
      rgba: Uint8ClampedArray,
      w: number,
      h: number,
      precomputedQuad?: Quad | null,
      batchIndex?: number,
      total?: number,
    ): Promise<ReviewTarget | null> => {
      if (!activeExam) return null;

      const omrResult = processSheetImage(
        rgba,
        w,
        h,
        {
          part1Count: activeExam.part1Count,
          part2Count: activeExam.part2Count,
          fillThreshold: settings.fillThreshold,
          ambiguityMargin: settings.ambiguityMargin,
          offsetX: settings.offsetX,
          offsetY: settings.offsetY,
          sttMode: settings.sttMode ?? 'left2',
        },
        precomputedQuad,
      );

      if (!omrResult.success) {
        setScanError(
          omrResult.error || 'Không nhận diện được 4 ô vuông đen ở 4 góc phiếu.',
        );
        return null;
      }

      const { matchedCode, key: matchedKey } = resolveAnswerKey(
        activeExam,
        omrResult.examCode,
      );
      const effectiveCode = matchedCode || omrResult.examCode;

      const gradeRes = gradeSubmission(
        activeExam,
        effectiveCode,
        omrResult.part1Answers,
        omrResult.part2Answers,
        omrResult.ambiguousItems,
        { sbd: omrResult.sbd },
      );

      // Lookup student in selected class roster by STT (normalized) or exact SBD
      let matchedStudentName = '';
      let matchedClassName = classRoom?.name || '';
      if (classRoom && omrResult.sbd) {
        const scannedStt = normalizeStt(omrResult.sbd);
        const found = classRoom.students.find((st) => {
          if (scannedStt !== null && st.stt !== undefined && st.stt === scannedStt) {
            return true;
          }
          return st.sbd.trim() === omrResult.sbd.trim();
        });
        if (found) {
          matchedStudentName = found.name;
          if (found.className) matchedClassName = found.className;
        }
      }

      const artifacts = await renderAnnotatedSheet(
        omrResult,
        activeExam,
        effectiveCode,
        omrResult.part1Answers,
        omrResult.part2Answers,
        gradeRes,
        matchedKey,
        {
          sbd: omrResult.sbd,
          studentName: matchedStudentName,
          className: matchedClassName,
        },
      );

      const submission: Submission = {
        id: `sub_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        examId: activeExam.id,
        classId: classRoom?.id,
        createdAt: Date.now(),
        sbd: omrResult.sbd,
        studentName: matchedStudentName,
        className: matchedClassName,
        examCode: effectiveCode,
        detectedExamCode: omrResult.examCode,
        part1Answers: omrResult.part1Answers,
        part2Answers: omrResult.part2Answers,
        part1CorrectCount: gradeRes.part1CorrectCount,
        part1Score: gradeRes.part1Score,
        part2Score: gradeRes.part2Score,
        totalScore: gradeRes.totalScore,
        flags: gradeRes.flags,
        ambiguousItems: omrResult.ambiguousItems,
        annotatedImageBlob: artifacts.annotatedImageBlob,
        nameCropDataUrl: artifacts.nameCropDataUrl,
        codeCropDataUrl: artifacts.codeCropDataUrl,
      };

      return {
        mode: 'new',
        submission,
        omrResult,
        batchIndex,
        batchTotal: total,
      };
    },
    [activeExam, classRoom, settings],
  );

  const grabVideoFrame = useCallback((video: HTMLVideoElement) => {
    const vw = video.videoWidth;
    const vh = video.videoHeight;
    if (!vw || !vh) return null;

    const capCanvas = document.createElement('canvas');
    capCanvas.width = vw;
    capCanvas.height = vh;
    const ctx = capCanvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(video, 0, 0, vw, vh);
    const imgData = ctx.getImageData(0, 0, vw, vh);
    capCanvas.width = 0;
    capCanvas.height = 0;
    return { data: imgData.data, vw, vh };
  }, []);

  const captureFromVideo = useCallback(async () => {
    const video = videoRef.current;
    if (!video || !activeExam || busyRef.current || video.readyState < 2) return;
    busyRef.current = true;
    setScanError('');
    setProcessingMsg('Đang phân tích phiếu...');

    try {
      let lastFrame: { data: Uint8ClampedArray; vw: number; vh: number } | null = null;
      let matchedQuad: Quad | null = null;

      // Try up to 3 rapid frames (~65ms apart) so transient blur doesn't fail capture
      for (let attempt = 0; attempt < 3; attempt++) {
        if (attempt > 0) {
          await new Promise((r) => setTimeout(r, 65));
        }
        const frame = grabVideoFrame(video);
        if (!frame) continue;
        lastFrame = frame;
        const found = detectSheetQuad(frame.data, frame.vw, frame.vh).quad;
        if (found) {
          matchedQuad = found;
          break;
        }
      }

      if (!lastFrame) return;

      // Fallback: if live viewfinder had a fresh corner lock (< 700ms), refine it on full-res frame
      if (!matchedQuad && lastLockMetaRef.current && Date.now() - lastLockMetaRef.current.ts <= 700) {
        const meta = lastLockMetaRef.current;
        const sx = lastFrame.vw / meta.dw;
        const sy = lastFrame.vh / meta.dh;
        const scaledQuad: Quad = {
          tl: { x: meta.quad.tl.x * sx, y: meta.quad.tl.y * sy },
          tr: { x: meta.quad.tr.x * sx, y: meta.quad.tr.y * sy },
          br: { x: meta.quad.br.x * sx, y: meta.quad.br.y * sy },
          bl: { x: meta.quad.bl.x * sx, y: meta.quad.bl.y * sy },
        };
        matchedQuad = refineQuadOnRgba(lastFrame.data, lastFrame.vw, lastFrame.vh, scaledQuad);
      }

      const target = await gradeAndBuildTarget(
        lastFrame.data,
        lastFrame.vw,
        lastFrame.vh,
        matchedQuad,
      );
      if (target) {
        if (settings.soundEnabled) playBeep();
        setBatchTotal(1);
        setBatchDone(0);
        setReviewQueue([target]);
      }
    } finally {
      setProcessingMsg('');
      stableCountRef.current = 0;
      missCountRef.current = 0;
      lastQuadRef.current = null;
      lastLockMetaRef.current = null;
      busyRef.current = false;
    }
  }, [activeExam, grabVideoFrame, gradeAndBuildTarget, settings.soundEnabled]);

  // Live corner detection loop (~11 fps)
  useEffect(() => {
    if (cameraState !== 'active' || isReviewOpen || !activeExam) {
      setCornerLocked(false);
      missCountRef.current = 0;
      return;
    }

    let timerId = 0;
    let cancelled = false;

    const tick = async () => {
      if (cancelled) return;
      const video = videoRef.current;
      const overlay = overlayCanvasRef.current;

      if (video && overlay && video.readyState >= 2 && !busyRef.current) {
        const vw = video.videoWidth;
        const vh = video.videoHeight;
        if (vw > 0 && vh > 0) {
          if (overlay.width !== overlay.clientWidth || overlay.height !== overlay.clientHeight) {
            overlay.width = overlay.clientWidth;
            overlay.height = overlay.clientHeight;
          }

          if (!detectCanvasRef.current) {
            detectCanvasRef.current = document.createElement('canvas');
          }
          const dc = detectCanvasRef.current;
          const scale = Math.min(1, 640 / Math.max(vw, vh));
          const dw = Math.round(vw * scale);
          const dh = Math.round(vh * scale);
          if (dc.width !== dw || dc.height !== dh) {
            dc.width = dw;
            dc.height = dh;
          }

          const dctx = dc.getContext('2d', { willReadFrequently: true });
          const octx = overlay.getContext('2d');

          if (dctx && octx) {
            dctx.drawImage(video, 0, 0, dw, dh);
            const img = dctx.getImageData(0, 0, dw, dh);
            const { quad } = detectSheetQuad(img.data, dw, dh);

            if (quad) {
              missCountRef.current = 0;
              lastLockMetaRef.current = { quad, dw, dh, ts: Date.now() };
              octx.clearRect(0, 0, overlay.width, overlay.height);
              setCornerLocked(true);
              // Map video coordinates (object-cover) onto overlay
              const viewRatio = overlay.width / overlay.height;
              const vidRatio = dw / dh;
              let drawScale = 1;
              let offX = 0;
              let offY = 0;
              if (vidRatio > viewRatio) {
                drawScale = overlay.height / dh;
                offX = (overlay.width - dw * drawScale) / 2;
              } else {
                drawScale = overlay.width / dw;
                offY = (overlay.height - dh * drawScale) / 2;
              }

              const mapPt = (p: { x: number; y: number }) => ({
                x: p.x * drawScale + offX,
                y: p.y * drawScale + offY,
              });
              const pts = [
                mapPt(quad.tl),
                mapPt(quad.tr),
                mapPt(quad.br),
                mapPt(quad.bl),
              ];

              octx.save();
              octx.beginPath();
              octx.moveTo(pts[0].x, pts[0].y);
              octx.lineTo(pts[1].x, pts[1].y);
              octx.lineTo(pts[2].x, pts[2].y);
              octx.lineTo(pts[3].x, pts[3].y);
              octx.closePath();
              octx.strokeStyle = '#10b981';
              octx.lineWidth = 4;
              octx.fillStyle = 'rgba(16, 185, 129, 0.12)';
              octx.fill();
              octx.stroke();
              octx.restore();

              // Check stability across consecutive frames for auto-capture
              const prev = lastQuadRef.current;
              const moveTol = Math.max(18, dw * 0.04);
              if (prev) {
                const maxDelta = Math.max(
                  Math.hypot(quad.tl.x - prev.tl.x, quad.tl.y - prev.tl.y),
                  Math.hypot(quad.tr.x - prev.tr.x, quad.tr.y - prev.tr.y),
                  Math.hypot(quad.br.x - prev.br.x, quad.br.y - prev.br.y),
                  Math.hypot(quad.bl.x - prev.bl.x, quad.bl.y - prev.bl.y),
                );
                if (maxDelta < moveTol) {
                  stableCountRef.current++;
                } else {
                  stableCountRef.current = 0;
                }
              } else {
                stableCountRef.current = 1;
              }
              lastQuadRef.current = quad;

              if (settings.autoCaptureEnabled && stableCountRef.current >= 2) {
                await captureFromVideo();
              }
            } else {
              missCountRef.current++;
              if (missCountRef.current >= 2) {
                octx.clearRect(0, 0, overlay.width, overlay.height);
                setCornerLocked(false);
                stableCountRef.current = 0;
                lastQuadRef.current = null;
              }
            }
          }
        }
      }

      if (!cancelled) {
        timerId = window.setTimeout(tick, 90);
      }
    };

    timerId = window.setTimeout(tick, 120);
    return () => {
      cancelled = true;
      window.clearTimeout(timerId);
    };
  }, [
    cameraState,
    isReviewOpen,
    activeExam,
    settings.autoCaptureEnabled,
    captureFromVideo,
  ]);

  const handleFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0 || !activeExam) return;

    setScanError('');
    busyRef.current = true;
    const targets: ReviewTarget[] = [];
    let failedCount = 0;

    try {
      for (let i = 0; i < files.length; i++) {
        setProcessingMsg(`Đang đọc ảnh ${i + 1}/${files.length}...`);
        try {
          const rgbaImg = await loadFileToRgba(files[i]);
          const target = await gradeAndBuildTarget(
            rgbaImg.data,
            rgbaImg.width,
            rgbaImg.height,
            null,
            i + 1,
            files.length,
          );
          if (target) targets.push(target);
          else failedCount++;
        } catch {
          failedCount++;
        }
      }

      if (targets.length > 0) {
        if (settings.soundEnabled) playBeep();
        // Renumber batch indices cleanly for valid targets
        const numbered = targets.map((t, idx) => ({
          ...t,
          batchIndex: idx + 1,
          batchTotal: targets.length,
        }));
        setBatchTotal(numbered.length);
        setBatchDone(0);
        setReviewQueue(numbered);
      }
      if (failedCount > 0) {
        setScanError(
          `${failedCount} ảnh không nhận diện được đủ 4 góc đen của phiếu v31.0. Hãy chụp rõ cả 4 góc đen trên nền sáng/tối tương phản.`,
        );
      }
    } finally {
      setProcessingMsg('');
      busyRef.current = false;
    }
  };

  const handleModalClassChange = useCallback(
    (id: string) => {
      void onSelectClass(id);
    },
    [onSelectClass],
  );

  if (!activeExam) {
    return (
      <div className="flex min-h-[75vh] flex-col items-center justify-center p-6 text-center pb-24">
        <Camera className="h-12 w-12 text-slate-300" />
        <h2 className="mt-3 text-lg font-bold text-slate-900">
          Chưa chọn kỳ thi để chấm
        </h2>
        <p className="mt-1 max-w-xs text-xs text-slate-500">
          Vào mục <strong>Kỳ thi</strong> để tạo bài thi (hoặc chọn bài mẫu Tin học 10) và nhập đáp án trước khi quét phiếu.
        </p>
        <button
          onClick={onGoToExams}
          className="mt-4 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-bold text-white"
        >
          Đến mục Kỳ thi
        </button>
      </div>
    );
  }

  const keyCount = Object.keys(activeExam.answerKeys).length;
  const currentTarget = reviewQueue[0];

  return (
    <div className="relative flex h-[calc(100dvh-68px)] flex-col bg-slate-950 text-white">
      {/* Top Active Exam & Class Bar */}
      <div className="z-10 flex items-center justify-between gap-1.5 bg-slate-900 px-3 py-2 pt-safe">
        <select
          value={activeExam.id}
          onChange={(e) => onSelectExam(e.target.value)}
          className="min-w-0 flex-[1.2] truncate rounded-xl border border-slate-700 bg-slate-800 px-2 py-1.5 text-xs font-bold text-white"
        >
          {exams.map((ex) => (
            <option key={ex.id} value={ex.id}>
              {ex.name} ({Object.keys(ex.answerKeys).length} mã)
            </option>
          ))}
        </select>

        {classes.length > 0 && (
          <select
            value={classRoom?.id || ''}
            onChange={(e) => onSelectClass(e.target.value)}
            className="min-w-0 flex-1 truncate rounded-xl border border-slate-700 bg-slate-800 px-2 py-1.5 text-xs font-bold text-emerald-300"
            title="Chọn lớp đang chấm"
          >
            {classes.map((c) => (
              <option key={c.id} value={c.id}>
                Lớp {c.name}
              </option>
            ))}
          </select>
        )}

        <button
          onClick={() =>
            onSaveSettings({ autoCaptureEnabled: !settings.autoCaptureEnabled })
          }
          className={`flex shrink-0 items-center gap-1 rounded-xl px-2.5 py-1.5 text-[11px] font-bold ${
            settings.autoCaptureEnabled
              ? 'bg-emerald-600 text-white'
              : 'bg-slate-800 text-slate-300'
          }`}
          title="Tự động chụp khi khóa 4 góc"
        >
          <Zap className="h-3.5 w-3.5" />
          {settings.autoCaptureEnabled ? 'Tự bắt' : 'Thủ công'}
        </button>

        <button
          onClick={() => onSaveSettings({ soundEnabled: !settings.soundEnabled })}
          className="rounded-xl bg-slate-800 p-1.5 text-slate-300"
          title="Âm thanh báo"
        >
          {settings.soundEnabled ? (
            <Volume2 className="h-4 w-4 text-emerald-400" />
          ) : (
            <VolumeX className="h-4 w-4" />
          )}
        </button>
      </div>

      {keyCount === 0 && (
        <div className="z-10 flex items-center justify-between bg-amber-500/95 px-3 py-1.5 text-xs font-bold text-slate-950">
          <span>Bài thi này chưa có mã đề đáp án!</span>
          <button onClick={onGoToExams} className="underline">
            Nhập đáp án
          </button>
        </div>
      )}

      {classes.length === 0 && (
        <div className="z-10 flex items-center justify-between bg-amber-400/95 px-3 py-1.5 text-xs font-bold text-slate-950">
          <span>Chưa nạp 6 lớp (0 lớp) — chưa tự điền Họ tên</span>
          <button onClick={onGoToSettings} className="underline">
            Nạp ngay
          </button>
        </div>
      )}

      {/* Camera Viewfinder */}
      <div
        onClick={() => {
          if (cameraState === 'active' && !processingMsg) {
            void captureFromVideo();
          }
        }}
        className={`relative flex-1 overflow-hidden ${cameraState === 'active' ? 'cursor-pointer' : ''}`}
      >
        <div className="pointer-events-none absolute top-2 right-2 z-10 rounded-full bg-slate-950/80 px-2.5 py-0.5 text-[10px] font-semibold text-slate-200">
          v2.0 • {classes.length} lớp
        </div>
        <video
          ref={videoRef}
          playsInline
          muted
          autoPlay
          className="h-full w-full object-cover"
        />
        <canvas
          ref={overlayCanvasRef}
          className="pointer-events-none absolute inset-0 h-full w-full"
        />

        {/* Guide Frame when not locked */}
        {cameraState === 'active' && !cornerLocked && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6">
            <div className="aspect-[1000/1380] h-[76%] max-w-full rounded-2xl border-2 border-dashed border-white/60">
              <div className="flex h-full items-end justify-center pb-3">
                <span className="rounded-full bg-slate-950/75 px-3 py-1 text-[11px] font-medium text-white">
                  Đưa 4 ô vuông đen ở 4 góc phiếu vào khung
                </span>
              </div>
            </div>
          </div>
        )}

        {cameraState === 'active' && cornerLocked && (
          <div className="pointer-events-none absolute top-4 left-1/2 -translate-x-1/2 rounded-full bg-emerald-600/90 px-3 py-1 text-xs font-bold text-white shadow">
            Đã khóa 4 góc — Chạm để chụp hoặc giữ yên
          </div>
        )}

        {/* Fallback when camera blocked or non-HTTPS */}
        {(cameraState === 'denied' || cameraState === 'unavailable') && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="absolute inset-0 flex flex-col items-center justify-center bg-slate-900/95 p-6 text-center"
          >
            <AlertCircle className="h-10 w-10 text-amber-400" />
            <p className="mt-3 max-w-sm text-sm font-semibold text-white">
              {cameraError}
            </p>
            <div className="mt-5 flex flex-col gap-3 w-full max-w-xs">
              <label className="flex cursor-pointer items-center justify-center gap-2 rounded-2xl bg-emerald-600 px-4 py-3 text-sm font-bold text-white">
                <Camera className="h-5 w-5" /> Mở Camera hệ thống để chụp
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={handleFilesSelected}
                  className="hidden"
                />
              </label>
              <label className="flex cursor-pointer items-center justify-center gap-2 rounded-2xl border border-slate-600 bg-slate-800 px-4 py-3 text-sm font-bold text-white">
                <ImageIcon className="h-5 w-5" /> Chọn ảnh từ Thư viện
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  onChange={handleFilesSelected}
                  className="hidden"
                />
              </label>
              <button
                onClick={startCamera}
                className="flex items-center justify-center gap-1.5 text-xs font-semibold text-slate-400 underline"
              >
                <RefreshCw className="h-3.5 w-3.5" /> Thử mở lại camera trực tiếp
              </button>
            </div>
          </div>
        )}

        {/* Processing Spinner */}
        {processingMsg && (
          <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-slate-950/75 backdrop-blur-xs">
            <Loader2 className="h-9 w-9 animate-spin text-emerald-400" />
            <p className="mt-2 text-sm font-bold text-white">{processingMsg}</p>
          </div>
        )}

        {/* Scan Error Banner */}
        {scanError && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="absolute right-3 bottom-3 left-3 z-20 flex items-center justify-between gap-2 rounded-2xl bg-rose-600/95 px-3.5 py-2.5 text-xs font-semibold text-white shadow-lg"
          >
            <span>{scanError}</span>
            <button
              onClick={(e) => {
                e.stopPropagation();
                setScanError('');
              }}
              className="shrink-0 rounded-lg bg-rose-800 px-2 py-1 text-[11px]"
            >
              Đóng
            </button>
          </div>
        )}
      </div>

      {/* Bottom Shutter & Gallery Controls */}
      <div className="flex items-center justify-around bg-slate-900 px-6 py-3">
        <label className="flex cursor-pointer flex-col items-center gap-1 text-xs font-semibold text-slate-300 active:text-white">
          <div className="flex h-11 w-11 items-center justify-center rounded-full bg-slate-800">
            <ImageIcon className="h-5 w-5" />
          </div>
          <span>Thư viện</span>
          <input
            type="file"
            accept="image/*"
            multiple
            onChange={handleFilesSelected}
            className="hidden"
          />
        </label>

        <button
          onClick={captureFromVideo}
          disabled={cameraState !== 'active' || Boolean(processingMsg)}
          className="flex h-16 w-16 items-center justify-center rounded-full border-4 border-white bg-emerald-500 shadow-lg active:scale-95 disabled:opacity-40"
          aria-label="Chụp & Chấm"
        >
          <Camera className="h-7 w-7 text-slate-950" />
        </button>

        <label className="flex cursor-pointer flex-col items-center gap-1 text-xs font-semibold text-slate-300 active:text-white">
          <div className="flex h-11 w-11 items-center justify-center rounded-full bg-slate-800">
            <Camera className="h-5 w-5 text-emerald-400" />
          </div>
          <span>Ảnh nét</span>
          <input
            type="file"
            accept="image/*"
            capture="environment"
            onChange={handleFilesSelected}
            className="hidden"
          />
        </label>
      </div>

      {/* Quick Review Modal */}
      {currentTarget && (
        <QuickReviewModal
          target={{
            ...currentTarget,
            batchIndex: batchDone + 1,
            batchTotal: batchTotal || reviewQueue.length,
          }}
          exam={activeExam}
          classRoom={classRoom}
          classes={classes}
          existingSubmissions={submissions}
          sttMode={settings.sttMode ?? 'left2'}
          onChangeActiveClass={handleModalClassChange}
          onGoToSettings={onGoToSettings}
          onSave={async (sub) => {
            await onSaveSubmission(sub);
            setBatchDone((d) => d + 1);
            setReviewQueue((q) => q.slice(1));
          }}
          onCancel={() => {
            setBatchDone((d) => d + 1);
            setReviewQueue((q) => q.slice(1));
          }}
        />
      )}
    </div>
  );
};
