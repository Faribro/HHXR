'use client'

import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import {
  ArrowLeft,
  ChevronRight,
  Download,
  Eye,
  FileText,
  Folder,
  LayoutGrid,
  List,
  ScanLine,
  X,
} from 'lucide-react'
import TopHeader from './TopHeader'
import KpiSummaryBar from './KpiSummaryBar'
import DriveFolderTile from './DriveFolderTile'
import UploadHeatmapCard from './UploadHeatmapCard'
import MissingFilesCard from './MissingFilesCard'
import TelemetryCard from './TelemetryCard'
import PdfReportViewer from './PdfReportViewer'
import DicomViewer from './DicomViewer'
import type { DriveFileSummary, DriveTreeResponse, FolderSummary } from '@/lib/vision/driveIndex'

type SortKey = 'name_asc' | 'name_desc' | 'files_desc'

function formatFileSize(bytes: number): string {
  if (!bytes || bytes <= 0) return '—'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1_048_576) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1_048_576).toFixed(2)} MB`
}

export default function SamadhaanDashboard({ initialFolderName }: { initialFolderName?: string }) {
  const router = useRouter()
  const searchParams = useSearchParams()
  const folderIdFromUrl = searchParams.get('folderId') || ''

  const [tree, setTree] = useState<DriveTreeResponse | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [isSyncing, setIsSyncing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [burningFolderId, setBurningFolderId] = useState<string | null>(null)
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid')
  const [sortKey, setSortKey] = useState<SortKey>('name_asc')
  const [activeFile, setActiveFile] = useState<DriveFileSummary | null>(null)
  const [isViewerMaximized, setIsViewerMaximized] = useState(false)
  const [didAutoResolveInitial, setDidAutoResolveInitial] = useState(false)

  const fetchTree = useCallback(async (folderId?: string): Promise<DriveTreeResponse> => {
    const qs = new URLSearchParams()
    if (folderId) qs.set('folderId', folderId)
    const res = await fetch(`/api/vision/drive/tree${qs.toString() ? `?${qs.toString()}` : ''}`, {
      cache: 'no-store',
    })
    const json = (await res.json()) as DriveTreeResponse & { error?: string }
    if (!res.ok) {
      throw new Error(json.error || `Failed to load Drive folder (HTTP ${res.status})`)
    }
    return json
  }, [])

  const loadFolder = useCallback(
    async (folderId?: string, pushUrl = true) => {
      setIsLoading(true)
      setError(null)
      try {
        const data = await fetchTree(folderId)
        setTree(data)
        if (pushUrl) {
          const url = data.currentFolder.isRoot
            ? '/vision'
            : `/vision?folderId=${encodeURIComponent(data.currentFolder.id)}`
          router.push(url, { scroll: false })
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to load Drive archive')
      } finally {
        setIsLoading(false)
      }
    },
    [fetchTree, router]
  )

  useEffect(() => {
    let active = true
    ;(async () => {
      setIsLoading(true)
      setError(null)
      try {
        const data = await fetchTree(folderIdFromUrl || undefined)
        if (!active) return
        if (initialFolderName && !folderIdFromUrl && !didAutoResolveInitial && data.configured) {
          setDidAutoResolveInitial(true)
          const match = data.folders.find(
            (f) => f.name.toLowerCase() === initialFolderName.toLowerCase()
          )
          if (match) {
            const sub = await fetchTree(match.id)
            if (!active) return
            setTree(sub)
            router.replace(`/vision?folderId=${encodeURIComponent(match.id)}`, { scroll: false })
            return
          }
        }
        setTree(data)
      } catch (err) {
        if (!active) return
        setError(err instanceof Error ? err.message : 'Unable to load Drive archive')
      } finally {
        if (active) setIsLoading(false)
      }
    })()
    return () => {
      active = false
    }
  }, [fetchTree, folderIdFromUrl, initialFolderName, didAutoResolveInitial, router])

  const handleOpenFolder = useCallback(
    async (folder: FolderSummary) => {
      if (burningFolderId) return
      setBurningFolderId(folder.id)
      setActiveFile(null)

      const burnTimer = new Promise((resolve) => setTimeout(resolve, 500))
      const dataPromise = fetchTree(folder.id)

      try {
        const [, nextTree] = await Promise.all([burnTimer, dataPromise])
        setTree(nextTree)
        router.push(`/vision?folderId=${encodeURIComponent(nextTree.currentFolder.id)}`, { scroll: false })
      } catch (err) {
        await burnTimer
        setError(err instanceof Error ? err.message : 'Failed to open folder')
      } finally {
        setBurningFolderId(null)
      }
    },
    [burningFolderId, fetchTree, router]
  )

  const handleSync = useCallback(async (full = false) => {
    setIsSyncing(true)
    setError(null)
    try {
      const syncRes = await fetch(`/api/vision/drive/sync${full ? '?full=true' : ''}`, { method: 'POST' })
      if (!syncRes.ok) {
        const body = (await syncRes.json().catch(() => ({}))) as { error?: string }
        throw new Error(body.error || `Drive sync failed (HTTP ${syncRes.status})`)
      }
      await loadFolder(tree?.currentFolder.isRoot ? undefined : tree?.currentFolder.id, false)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Drive sync failed')
    } finally {
      setIsSyncing(false)
    }
  }, [loadFolder, tree])

  // Bounded polling: stop after 6 polls so UI never spins forever on Cloud Run CPU throttling
  const pollCountRef = React.useRef(0)
  useEffect(() => {
    if (!tree || tree.crawlState !== 'indexing') {
      pollCountRef.current = 0
      return
    }
    if (pollCountRef.current >= 6) return
    const timer = setTimeout(() => {
      pollCountRef.current += 1
      void fetchTree(tree.currentFolder.isRoot ? undefined : tree.currentFolder.id)
        .then((next) => setTree(next))
        .catch(() => undefined)
    }, 4500)
    return () => clearTimeout(timer)
  }, [tree, fetchTree])

  const sortedFolders = useMemo(() => {
    const list = [...(tree?.folders || [])]
    if (sortKey === 'name_asc') list.sort((a, b) => a.name.localeCompare(b.name))
    else if (sortKey === 'name_desc') list.sort((a, b) => b.name.localeCompare(a.name))
    else list.sort((a, b) => b.totalFiles - a.totalFiles)
    return list
  }, [tree?.folders, sortKey])

  const pdfFiles = useMemo(
    () => (tree?.files || []).filter((f) => f.ext === 'pdf'),
    [tree?.files]
  )
  const dcmFiles = useMemo(
    () => (tree?.files || []).filter((f) => f.ext === 'dcm' || f.ext === 'dicom'),
    [tree?.files]
  )

  const isRoot = tree ? tree.currentFolder.isRoot : true
  const breadcrumbs = tree?.currentFolder.breadcrumbs || []
  const parentCrumb = breadcrumbs.length > 1 ? breadcrumbs[breadcrumbs.length - 2] : null

  return (
    <div className="min-h-screen bg-[#F7F6F1] text-[#0F172A] flex flex-col">
      <TopHeader
        isSyncing={isSyncing}
        onSync={() => void handleSync(false)}
        activeLocation={tree?.currentFolder.isRoot ? 'Archive Root' : tree?.currentFolder.name || 'Archive Root'}
        telemetryLabel={
          tree?.crawlState === 'indexing'
            ? `INDEXING · ${tree.indexedNodes.toLocaleString('en-IN')} NODES`
            : tree?.crawlState === 'error'
            ? 'INDEX PAUSED — RETRY'
            : tree?.crawlState === 'idle' && tree.indexedNodes === 0
            ? 'LIVE DRIVE · AWAITING INDEX'
            : `INDEX READY · ${(tree?.indexedNodes ?? 0).toLocaleString('en-IN')} NODES`
        }
        onGoHome={() => {
          setActiveFile(null)
          loadFolder(undefined, true)
        }}
      />

      <main
        id="main-content"
        className="mx-auto flex w-full max-w-[1600px] flex-1 flex-col gap-5 px-4 pt-5 pb-20 md:px-8"
      >
        {/* Unified 4-Column Light Comic-Swiss KPI Strip (Root Only) */}
        {isRoot && tree && <KpiSummaryBar kpis={tree.kpis} isLoading={isLoading} />}

        {error && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 border-2 border-[#E11D48] bg-[#FFE4E6] px-4 py-3 text-sm font-semibold text-[#9F1239] shadow-[3px_3px_0_#9F1239]"
          >
            <span>{error}</span>
            <button
              type="button"
              onClick={() => void loadFolder(folderIdFromUrl || undefined, false)}
              className="inline-flex items-center gap-1.5 rounded-[2px] border-[1.5px] border-[#9F1239] bg-white px-3 py-1 text-xs font-bold text-[#9F1239] hover:bg-rose-50 cursor-pointer"
            >
              Retry
            </button>
          </div>
        )}

        {!error && tree?.warnings && tree.warnings.length > 0 && (
          <div
            role="status"
            className="border-2 border-[#B45309] bg-[#FEF3C7] px-4 py-2.5 text-xs font-semibold text-[#78350F] shadow-[3px_3px_0_#B45309] space-y-1"
          >
            {tree.warnings.map((w, idx) => (
              <div key={idx}>{w}</div>
            ))}
          </div>
        )}

        {!error && (tree?.crawlState === 'error' || (tree?.crawlState === 'idle' && tree.indexedNodes === 0)) && (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-3 border-2 border-[#0F172A] bg-[#FEF3C7] px-4 py-2.5 text-xs font-semibold text-[#78350F] shadow-[3px_3px_0_#0F172A]"
          >
            <span>
              {tree?.crawlError || 'Live Drive folders are ready. Run a full index to compute exact file & storage totals.'}
            </span>
            <button
              type="button"
              disabled={isSyncing}
              onClick={() => void handleSync(true)}
              className="rounded-[2px] border-[1.5px] border-[#0F172A] bg-white px-3 py-1 text-xs font-bold text-[#0F172A] shadow-[2px_2px_0_#0F172A] hover:bg-[#EDE9FE] disabled:opacity-50 cursor-pointer"
            >
              {isSyncing ? 'Indexing…' : 'Retry Index'}
            </button>
          </div>
        )}

        {/* Main Workspace: Split 8/4 at Root, Full-Width on Deep Dive */}
        <div
          className={`grid flex-1 gap-6 ${
            isRoot ? 'grid-cols-1 lg:grid-cols-12' : 'grid-cols-1'
          }`}
        >
          {/* Left / Full-Width Drive Archive Explorer (Light Comic-Swiss Frame; Custom Folder & File Cards Untouched) */}
          <section
            aria-label="Explore Drive File Archive"
            className={`${
              isRoot ? 'lg:col-span-8' : 'w-full'
            } flex flex-col border-2 border-[#0F172A] bg-white rounded-none shadow-[4px_4px_0_#0F172A] overflow-hidden`}
          >
            {/* Flush Cream Title Bar */}
            <div className="bg-[#FFF8E6] border-b-2 border-[#0F172A] px-4 sm:px-5 py-3 flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-[13px] font-extrabold uppercase tracking-[0.06em] text-[#0F172A]">
                    Explore Drive File Archive
                  </h1>
                  {tree && (
                    <span className="border border-[#0F172A] bg-[#FEF3C7] px-2 py-0.5 text-[10px] font-mono font-bold uppercase text-[#0F172A] tabular-nums">
                      {sortedFolders.length > 0
                        ? `${String(sortedFolders.length).padStart(2, '0')} ${isRoot ? 'PARTNERS' : 'FOLDERS'}`
                        : `${String((tree.files || []).length).padStart(2, '0')} FILES`}
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-[11.5px] font-medium text-[#475569]">
                  Browse files directly from Google Drive. Click folders to deep dive into month, date, and inmate subfolders.
                </p>
              </div>

              {!isRoot && tree?.configured && (
                <a
                  href={`/api/vision/files/download-batch?source=drive&folderId=${encodeURIComponent(
                    tree.currentFolder.id
                  )}`}
                  className="inline-flex items-center gap-1.5 rounded-[2px] border-[1.5px] border-[#0F172A] bg-[#0B3C68] px-3 py-1.5 text-xs font-bold text-white shadow-[2px_2px_0_#0F172A] transition hover:bg-[#093256]"
                >
                  <Download className="h-3.5 w-3.5" />
                  Batch Download ZIP
                </a>
              )}
            </div>

            <div className="p-4 sm:p-5 flex-1 flex flex-col">
            {/* Breadcrumb Bar + View & Sort Controls */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#CBD5E1] pb-3.5">
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                {parentCrumb && (
                  <button
                    type="button"
                    onClick={() => {
                      setActiveFile(null)
                      loadFolder(parentCrumb.id, true)
                    }}
                    className="mr-1 inline-flex items-center gap-1 rounded-[2px] border-[1.5px] border-[#0F172A] bg-white px-2.5 py-1 font-bold text-[#0F172A] shadow-[1px_1px_0_#0F172A] transition hover:bg-[#FEF3C7]"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    Back
                  </button>
                )}

                {breadcrumbs.map((crumb, idx) => {
                  const isLast = idx === breadcrumbs.length - 1
                  return (
                    <React.Fragment key={crumb.id || `crumb-${idx}`}>
                      <button
                        type="button"
                        onClick={() => {
                          setActiveFile(null)
                          loadFolder(idx === 0 ? undefined : crumb.id, true)
                        }}
                        className={`inline-flex items-center gap-1.5 rounded-[2px] border-[1.5px] border-[#0F172A] px-2.5 py-1 font-bold transition shadow-[1px_1px_0_#0F172A] ${
                          isLast
                            ? 'bg-white text-[#0F172A]'
                            : 'bg-[#F8FAFC] text-[#475569] hover:bg-[#FEF3C7] hover:text-[#0F172A]'
                        }`}
                      >
                        <Folder className="h-3 w-3" />
                        {crumb.name}
                      </button>
                      {!isLast && <ChevronRight className="h-3.5 w-3.5 text-[#64748B]" />}
                    </React.Fragment>
                  )
                })}
              </div>

              <div className="flex items-center gap-2">
                <div className="inline-flex items-stretch border-[1.5px] border-[#0F172A] bg-white divide-x divide-[#0F172A] shadow-[2px_2px_0_#0F172A] text-xs">
                  <button
                    type="button"
                    onClick={() => setViewMode('grid')}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 font-bold transition ${
                      viewMode === 'grid'
                        ? 'bg-[#EDE9FE] text-[#0F172A]'
                        : 'bg-white text-[#475569] hover:bg-slate-50'
                    }`}
                  >
                    <LayoutGrid className="h-3.5 w-3.5" />
                    Grid
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode('list')}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 font-bold transition ${
                      viewMode === 'list'
                        ? 'bg-[#EDE9FE] text-[#0F172A]'
                        : 'bg-white text-[#475569] hover:bg-slate-50'
                    }`}
                  >
                    <List className="h-3.5 w-3.5" />
                    List
                  </button>
                </div>

                <select
                  aria-label="Sort folders"
                  value={sortKey}
                  onChange={(e) => setSortKey(e.target.value as SortKey)}
                  className="rounded-[2px] border-[1.5px] border-[#0F172A] bg-white px-2.5 py-1 text-xs font-bold text-[#0F172A] shadow-[2px_2px_0_#0F172A] focus:outline-none"
                >
                  <option value="name_asc">Sort: Name (A–Z)</option>
                  <option value="name_desc">Sort: Name (Z–A)</option>
                  <option value="files_desc">Sort: Most Files</option>
                </select>
              </div>
            </div>

            {/* Loading / Unconfigured / Empty / Content */}
            {isLoading && !tree ? (
              <div className="grid flex-1 grid-cols-1 gap-6 py-8 sm:grid-cols-2">
                <div className="aspect-[1.08/1] animate-pulse rounded-2xl bg-slate-100" />
                <div className="aspect-[1.08/1] animate-pulse rounded-2xl bg-slate-100" />
              </div>
            ) : tree && !tree.configured ? (
              <div className="my-6 rounded-xl border border-amber-200 bg-amber-50 p-6 text-center">
                <h2 className="text-sm font-bold text-amber-900">Google Drive Connection Required</h2>
                <p className="mt-2 text-xs text-amber-800 max-w-xl mx-auto">{tree.message}</p>
              </div>
            ) : (
              <div className="mt-5 flex-1 space-y-6">
                {/* Subfolders Grid / List */}
                {sortedFolders.length > 0 && (
                  viewMode === 'grid' ? (
                    <div
                      className={`grid gap-6 ${
                        isRoot
                          ? sortedFolders.length <= 2
                            ? 'grid-cols-1 sm:grid-cols-2 max-w-[920px]'
                            : 'grid-cols-1 sm:grid-cols-2 xl:grid-cols-3'
                          : 'grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5'
                      }`}
                    >
                      {sortedFolders.map((folder) => (
                        <div key={folder.id} className="flex flex-col gap-2">
                          <DriveFolderTile
                            folder={folder}
                            size={isRoot ? 'lg' : 'compact'}
                            isBurning={burningFolderId === folder.id}
                            onOpen={handleOpenFolder}
                          />
                          {isRoot && (folder.trackerSheetUrl || folder.masterRegisterSheetUrl) && (
                            <div className="flex flex-col gap-1.5 pt-0.5">
                              {folder.trackerSheetUrl && (
                                <a
                                  href={folder.trackerSheetUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  onClick={(e) => e.stopPropagation()}
                                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-[2px] border-[1.5px] border-[#0F172A] bg-[#F8FAFC] px-3 py-2 text-xs font-bold text-[#0B3C68] shadow-[2px_2px_0_#0F172A] transition hover:bg-[#EDE9FE]"
                                >
                                  <FileText className="h-3.5 w-3.5" />
                                  Open {folder.name} Tracker Sheet
                                </a>
                              )}
                              {folder.masterRegisterSheetUrl && (
                                <a
                                  href={folder.masterRegisterSheetUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  onClick={(e) => e.stopPropagation()}
                                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-[2px] border-[1.5px] border-[#0F172A] bg-white px-3 py-2 text-xs font-bold text-[#334155] shadow-[2px_2px_0_#0F172A] transition hover:bg-[#FEF3C7]"
                                >
                                  <FileText className="h-3.5 w-3.5 text-slate-500" />
                                  Open {folder.name} Extracted Data
                                </a>
                              )}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="overflow-hidden rounded-xl border border-slate-200">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-slate-50 text-slate-600 font-semibold">
                          <tr>
                            <th className="px-4 py-2.5">Folder</th>
                            <th className="px-4 py-2.5 text-right">Total Files</th>
                            <th className="px-4 py-2.5 text-right">DICOM (.dcm)</th>
                            <th className="px-4 py-2.5 text-right">PDF (.pdf)</th>
                            <th className="px-4 py-2.5 text-right">Size</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {sortedFolders.map((folder) => (
                            <tr
                              key={folder.id}
                              onClick={() => handleOpenFolder(folder)}
                              className="cursor-pointer transition hover:bg-sky-50/50"
                            >
                              <td className="px-4 py-2.5 font-semibold text-[#0B3C68] flex items-center gap-2">
                                <Folder className="h-4 w-4 text-amber-500" />
                                {folder.name}
                              </td>
                              <td className="px-4 py-2.5 text-right font-bold tabular-nums">
                                {folder.totalFiles.toLocaleString()}
                              </td>
                              <td className="px-4 py-2.5 text-right text-teal-700 tabular-nums">
                                {folder.dcmCount.toLocaleString()}
                              </td>
                              <td className="px-4 py-2.5 text-right text-rose-700 tabular-nums">
                                {folder.pdfCount.toLocaleString()}
                              </td>
                              <td className="px-4 py-2.5 text-right text-slate-500 tabular-nums">
                                {formatFileSize(folder.sizeBytes)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )
                )}

                {/* Leaf Level: Separated .pdf AI Screening Report & .dcm Chest X-Ray Cards */}
                {(pdfFiles.length > 0 || dcmFiles.length > 0) && (
                  <div className="space-y-4">
                    <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-700">
                      Clinical Files in {tree?.currentFolder.name}
                    </h2>
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                      {pdfFiles.map((file) => (
                        <div
                          key={file.id}
                          className="flex flex-col justify-between rounded-xl border border-rose-200/80 bg-rose-50/30 p-4"
                        >
                          <div className="flex items-start gap-3">
                            <img
                              src="/vision/icons/pdf_report_icon.png"
                              alt="PDF Report"
                              className="h-12 w-12 rounded-lg object-contain bg-white border border-rose-100 p-1"
                              onError={(e) => {
                                e.currentTarget.style.display = 'none'
                              }}
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-rose-700">
                                <FileText className="h-3.5 w-3.5" />
                                AI Screening Report (.pdf)
                              </div>
                              <div className="mt-1 truncate text-sm font-bold text-slate-900">
                                {file.name}
                              </div>
                              <div className="text-xs text-slate-500">{formatFileSize(file.sizeBytes)}</div>
                            </div>
                          </div>
                          <div className="mt-4 flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setActiveFile(file)}
                              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#0B3C68] px-3 py-2 text-xs font-semibold text-white transition hover:bg-[#093256]"
                            >
                              <Eye className="h-3.5 w-3.5" />
                              View Report
                            </button>
                            <a
                              href={file.downloadUrl}
                              className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
                            >
                              <Download className="h-3.5 w-3.5" />
                            </a>
                          </div>
                        </div>
                      ))}

                      {dcmFiles.map((file) => (
                        <div
                          key={file.id}
                          className="flex flex-col justify-between rounded-xl border border-teal-200/80 bg-teal-50/30 p-4"
                        >
                          <div className="flex items-start gap-3">
                            <img
                              src="/vision/icons/xray_chest_icon.png"
                              alt="DICOM X-Ray"
                              className="h-12 w-12 rounded-lg object-contain bg-white border border-teal-100 p-1"
                              onError={(e) => {
                                e.currentTarget.style.display = 'none'
                              }}
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-teal-700">
                                <ScanLine className="h-3.5 w-3.5" />
                                Chest X-Ray (.dcm)
                              </div>
                              <div className="mt-1 truncate text-sm font-bold text-slate-900">
                                {file.name}
                              </div>
                              <div className="text-xs text-slate-500">{formatFileSize(file.sizeBytes)}</div>
                            </div>
                          </div>
                          <div className="mt-4 flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setActiveFile(file)}
                              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-3 py-2 text-xs font-semibold text-white transition hover:bg-teal-800"
                            >
                              <Eye className="h-3.5 w-3.5" />
                              View X-Ray
                            </button>
                            <a
                              href={file.downloadUrl}
                              className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
                            >
                              <Download className="h-3.5 w-3.5" />
                            </a>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Active Clinical Viewer Modal/Panel */}
                {activeFile && (
                  <div className="space-y-2 pt-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-slate-700">
                        Viewing: {activeFile.name}
                      </span>
                      <button
                        type="button"
                        onClick={() => setActiveFile(null)}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                      >
                        <X className="h-3.5 w-3.5" />
                        Close Viewer
                      </button>
                    </div>
                    {activeFile.ext === 'pdf' ? (
                      <PdfReportViewer
                        fileUrl={activeFile.viewUrl}
                        filename={activeFile.name}
                        onClose={() => setActiveFile(null)}
                        isMaximized={isViewerMaximized}
                        onToggleMaximize={() => setIsViewerMaximized((v) => !v)}
                        onSwitchToXray={
                          dcmFiles[0] ? () => setActiveFile(dcmFiles[0]) : undefined
                        }
                      />
                    ) : (
                      <DicomViewer
                        fileUrl={activeFile.viewUrl}
                        filename={activeFile.name}
                        onClose={() => setActiveFile(null)}
                        isMaximized={isViewerMaximized}
                        onToggleMaximize={() => setIsViewerMaximized((v) => !v)}
                        onSwitchToPdf={
                          pdfFiles[0] ? () => setActiveFile(pdfFiles[0]) : undefined
                        }
                      />
                    )}
                  </div>
                )}

                {!error && sortedFolders.length === 0 && pdfFiles.length === 0 && dcmFiles.length === 0 && (
                  <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 p-10 text-center text-sm text-slate-500">
                    {tree?.crawlState === 'error' && tree.crawlError ? (
                      <div className="space-y-3">
                        <p className="font-semibold text-rose-700">{tree.crawlError}</p>
                        <button
                          type="button"
                          onClick={() => void loadFolder(folderIdFromUrl || undefined, false)}
                          className="inline-flex items-center gap-1.5 rounded-[2px] border-[1.5px] border-[#0F172A] bg-white px-3 py-1.5 text-xs font-bold text-[#0F172A] shadow-[2px_2px_0_#0F172A] hover:bg-[#FEF3C7] cursor-pointer"
                        >
                          Retry Loading Folder
                        </button>
                      </div>
                    ) : (
                      'This Drive folder is currently empty.'
                    )}
                  </div>
                )}
              </div>
            )}
            </div>
          </section>

          {/* Right Column Analytics (Root level only — Heatmap moved full-width below) */}
          {isRoot && tree && (
            <aside className="flex flex-col gap-5 lg:col-span-4" aria-label="Analytics Summary">
              <MissingFilesCard
                entries={tree.missingBreakdown}
                totalMissing={tree.kpis.missingTotal}
                totalConducted={tree.kpis.totalConducted}
                totalReady={tree.kpis.readyInDrive}
              />
              <TelemetryCard
                telemetry={tree.telemetry}
                crawlState={tree.crawlState}
              />
            </aside>
          )}
        </div>

        {/* Full-Width GitHub-Style Upload Heatmap (Root level only; hidden at depth >= 1) */}
        {isRoot && tree && (
          <UploadHeatmapCard
            heatmap={tree.heatmap}
            totalScreenings={tree.kpis.readyInDrive}
            isPartial={tree.isPartial}
          />
        )}
      </main>

      <footer className="border-t border-slate-200 bg-white px-4 py-3 text-center text-[11px] font-medium text-slate-500">
        SAMADHAAN OS &bull; National TB Elimination Programme (NTEP) &amp; India HIV/AIDS Alliance Partner Initiative &bull; Supported by MoHFW &amp; State Prison Authorities &bull; Google Cloud Run &amp; Drive API v3
      </footer>
    </div>
  )
}
