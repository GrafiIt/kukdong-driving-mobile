'use client'

import { useRef, useState, useEffect, useMemo } from 'react'
import useSWR from 'swr'
import * as XLSX from 'xlsx'
import { RefreshCw, Plus, Pencil, Trash2, X, FileSpreadsheet, Upload, Download, Search, ChevronLeft, ChevronRight } from 'lucide-react'
import { createClient } from '@/utils/supabase/client'
import { DriverAssignModal } from '@/components/admin/driver-assign-modal'

// ─────────────────────────────────────────
// 타입
// ─────────────────────────────────────────
export interface VehicleRow {
  id: string
  vehicle_number: string
  driver_id: string | null
  driver_name: string | null
  created_at: string
}

// ─────────────────────────────────────────
// Supabase fetcher (전체 데이터 반복 호출)
// ─────────────────────────────────────────
async function fetchVehicles(): Promise<VehicleRow[]> {
  const supabase = createClient()
  let allData: VehicleRow[] = []
  let hasMore = true
  let start = 0
  const limit = 1000

  // 데이터가 끝날 때까지 1000개씩 반복해서 가져와서 합칩니다.
  while (hasMore) {
    const { data, error } = await supabase
      .schema('driver-checklist')
      .from('kukdong_vehicles')
      .select('id, vehicle_number, driver_id, driver_name, created_at')
      .order('created_at', { ascending: true })
      .range(start, start + limit - 1)

    if (error) throw new Error(error.message)

    if (data && data.length > 0) {
      allData = [...allData, ...(data as VehicleRow[])]
      start += limit
      // 1000개를 꽉 채워서 가져오지 않았다면 마지막 페이지이므로 중단
      if (data.length < limit) {
        hasMore = false
      }
    } else {
      hasMore = false
    }
  }

  return allData
}

// ─────────────────────────────────────────
// 배치(Chunk) 헬퍼
// ─────────────────────────────────────────
function chunkArray<T>(arr: T[], size: number): T[][] {
  const chunks: T[][] = []
  for (let i = 0; i < arr.length; i += size) {
    chunks.push(arr.slice(i, i + size))
  }
  return chunks
}

const BATCH_SIZE = 500 // 대용량 업로드를 위해 500건으로 상향
const ITEMS_PER_PAGE = 100 // 한 페이지당 표시할 항목 수

// ─────────────────────────────────────────
// 메인 컴포넌트
// ─────────────────────────────────────────
export function VehicleManagement() {
  const { data, error, isLoading, mutate, isValidating } = useSWR(
    'admin-vehicles',
    fetchVehicles,
  )

  // ── 차량 단건 추가 모달 ──
  const [isAddOpen, setIsAddOpen] = useState(false)
  const [newVehicleNumber, setNewVehicleNumber] = useState('')
  const [adding, setAdding] = useState(false)
  const [addError, setAddError] = useState<string | null>(null)

  // ── 기사 배정 모달 ──
  const [assignTarget, setAssignTarget] = useState<VehicleRow | null>(null)

  // ── 삭제 진행 상태 ──
  const [deletingId, setDeletingId] = useState<string | null>(null)

  // ── 검색 및 페이지네이션 상태 ──
  const [searchTerm, setSearchTerm] = useState('')
  const [currentPage, setCurrentPage] = useState(1)

  // 검색어가 변경되면 페이지를 1로 리셋
  useEffect(() => {
    setCurrentPage(1)
  }, [searchTerm])

  // ── 데이터 필터링 및 페이징 처리 (Client-Side) ──
  const filteredData = useMemo(() => {
    const safeData = data || []
    if (!searchTerm.trim()) return safeData
    const lowerTerm = searchTerm.toLowerCase()
    return safeData.filter(
      (row) =>
        row.vehicle_number.toLowerCase().includes(lowerTerm) ||
        row.driver_name?.toLowerCase().includes(lowerTerm)
    )
  }, [data, searchTerm])

  const totalPages = Math.max(1, Math.ceil(filteredData.length / ITEMS_PER_PAGE))
  const paginatedData = filteredData.slice(
    (currentPage - 1) * ITEMS_PER_PAGE,
    currentPage * ITEMS_PER_PAGE
  )

  // ── 엑셀 대량 등록 모달 ──
  const [isExcelOpen, setIsExcelOpen] = useState(false)
  const [isDragOver, setIsDragOver] = useState(false)
  const [bulkUploading, setBulkUploading] = useState(false)
  const [bulkProgress, setBulkProgress] = useState<{ done: number; total: number } | null>(null)
  const [bulkResult, setBulkResult] = useState<string | null>(null)
  const [bulkError, setBulkError] = useState<string | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  // ── 차량 추가 (INSERT) ──
  const handleAddVehicle = async () => {
    const trimmed = newVehicleNumber.trim()
    if (trimmed === '') {
      setAddError('차량번호를 입력해 주세요.')
      return
    }

    if (data?.some((v) => v.vehicle_number === trimmed)) {
      setAddError('이미 등록된 차량번호입니다.')
      return
    }

    setAdding(true)
    setAddError(null)
    try {
      const supabase = createClient()
      const { error: insertError } = await supabase
        .schema('driver-checklist')
        .from('kukdong_vehicles')
        .insert({ vehicle_number: trimmed })

      if (insertError) throw new Error(insertError.message)

      setNewVehicleNumber('')
      setIsAddOpen(false)
      await mutate()
    } catch (err) {
      setAddError(err instanceof Error ? err.message : '차량 추가 중 오류가 발생했습니다.')
    } finally {
      setAdding(false)
    }
  }

  // ── 차량 삭제 ──
  const handleDelete = async (row: VehicleRow) => {
    if (!window.confirm(`'${row.vehicle_number}' 차량을 삭제하시겠습니까?`)) return

    setDeletingId(row.id)
    try {
      const supabase = createClient()
      const { error: deleteError } = await supabase
        .schema('driver-checklist')
        .from('kukdong_vehicles')
        .delete()
        .eq('id', row.id)

      if (deleteError) throw new Error(deleteError.message)
      await mutate()
    } catch (err) {
      alert(err instanceof Error ? err.message : '삭제 중 오류가 발생했습니다.')
    } finally {
      setDeletingId(null)
    }
  }

  // ── 엑셀 양식 다운로드 ──
  const handleDownloadTemplate = () => {
    const ws = XLSX.utils.aoa_to_sheet([
      ['차량번호'],
      ['12가 3456'],
      ['33가 4444'],
    ])
    ws['!cols'] = [{ wch: 16 }]
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, '차량목록')
    XLSX.writeFile(wb, '차량등록_양식.xlsx')
  }

  // ── 엑셀 파일 파싱 & 대량 등록 ──
  const handleBulkUpload = async (file: File) => {
    setBulkUploading(true)
    setBulkProgress(null)
    setBulkResult(null)
    setBulkError(null)

    try {
      const buffer = await file.arrayBuffer()
      const wb = XLSX.read(buffer, { type: 'array' })
      const ws = wb.Sheets[wb.SheetNames[0]]
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: '' })

      // 1. 엑셀 내 빈값 제거 및 자체 중복 제거
      const raw: string[] = rows
        .map((r) => String(r['차량번호'] ?? '').trim())
        .filter(Boolean)
      const uniqueInExcel = [...new Set(raw)]

      if (uniqueInExcel.length === 0) {
        setBulkError("'차량번호' 컬럼이 없거나 유효한 데이터가 없습니다.")
        return
      }

      const supabase = createClient()
      // 2. 500건 단위로 쪼개기 (12,000건 → 24번 요청)
      const batches = chunkArray(uniqueInExcel, BATCH_SIZE)
      let done = 0

      for (const batch of batches) {
        // 3. DB단에서 중복 무시 처리 (클라이언트 부하 제로)
        const { error: upsertError } = await supabase
          .schema('driver-checklist')
          .from('kukdong_vehicles')
          .upsert(
            batch.map((vn) => ({ vehicle_number: vn })),
            { onConflict: 'vehicle_number', ignoreDuplicates: true }
          )

        if (upsertError) throw new Error(upsertError.message)

        done += batch.length
        setBulkProgress({ done, total: uniqueInExcel.length })
      }

      setBulkResult(`총 ${uniqueInExcel.length}건 차량 점검 완료 (기존 중복 차량 건너뜀)`)
      await mutate()
    } catch (err) {
      setBulkError(err instanceof Error ? err.message : '파일 처리 중 오류가 발생했습니다.')
    } finally {
      setBulkUploading(false)
      setBulkProgress(null)
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
  }

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (file) handleBulkUpload(file)
  }

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    setIsDragOver(false)
    const file = e.dataTransfer.files?.[0]
    if (file) handleBulkUpload(file)
  }

  const resetExcelModal = () => {
    if (bulkUploading) return
    setIsExcelOpen(false)
    setBulkResult(null)
    setBulkError(null)
    setBulkProgress(null)
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  return (
    <div className="flex flex-col gap-4 h-full">
      {/* ── 헤더 타이틀 ── */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center justify-between">
        <div>
          <h2 className="text-xl font-bold text-slate-900">차량 및 기사 관리</h2>
          <p className="mt-1 text-sm text-slate-500">
            차량을 등록하고 전담 운전기사를 매칭합니다.
          </p>
        </div>

        {/* 우측 컨트롤 영역 */}
        <div className="flex flex-wrap items-center gap-2">
          {/* 검색 바 */}
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
            <input
              type="text"
              placeholder="차량번호 또는 기사 검색"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-56 rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-4 text-sm outline-none transition-colors focus:border-[#1e3a5f] focus:ring-1 focus:ring-[#1e3a5f]"
            />
          </div>

          <button
            onClick={() => mutate()}
            disabled={isValidating}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw size={16} className={isValidating ? 'animate-spin' : ''} />
            새로고침
          </button>
          <button
            onClick={() => {
              setBulkResult(null)
              setBulkError(null)
              setIsExcelOpen(true)
            }}
            className="inline-flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm font-semibold text-emerald-700 transition-colors hover:bg-emerald-100 active:bg-emerald-200"
          >
            <FileSpreadsheet size={16} />
            엑셀로 추가
          </button>
          <button
            onClick={() => {
              setNewVehicleNumber('')
              setAddError(null)
              setIsAddOpen(true)
            }}
            className="inline-flex items-center gap-2 rounded-lg bg-[#1e3a5f] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#162d4a] active:bg-[#0f2035]"
          >
            <Plus size={16} />
            차량 추가
          </button>
        </div>
      </div>

      {/* ── 테이블 ── */}
      <div
        className="rounded-xl border border-slate-200 bg-white overflow-hidden flex flex-col"
        style={{ maxHeight: 'calc(100vh - 240px)' }}
      >
        <div className="overflow-auto flex-1">
          <table className="w-full min-w-[640px] border-collapse text-sm">
            <thead className="sticky top-0 z-10">
              <tr className="bg-slate-100 border-b border-slate-200">
                <th
                  className="px-4 py-3 text-center text-xs font-bold text-slate-600 whitespace-nowrap"
                  style={{ width: 70 }}
                >
                  No.
                </th>
                <th className="px-4 py-3 text-left text-xs font-bold text-slate-600 whitespace-nowrap">
                  차량번호
                </th>
                <th className="px-4 py-3 text-left text-xs font-bold text-slate-600 whitespace-nowrap">
                  운전기사
                </th>
                <th
                  className="px-4 py-3 text-center text-xs font-bold text-slate-600 whitespace-nowrap"
                  style={{ width: 120 }}
                >
                  관리
                </th>
              </tr>
            </thead>
            <tbody>
              {isLoading && (
                <tr>
                  <td colSpan={4} className="py-14 text-center text-slate-400">
                    데이터를 불러오는 중입니다...
                  </td>
                </tr>
              )}

              {error && !isLoading && (
                <tr>
                  <td colSpan={4} className="py-14 text-center text-red-500">
                    데이터 조회 중 오류: {error.message}
                  </td>
                </tr>
              )}

              {!isLoading && !error && filteredData.length === 0 && (
                <tr>
                  <td colSpan={4} className="py-14 text-center text-slate-400">
                    검색 결과가 없거나 등록된 차량이 없습니다.
                  </td>
                </tr>
              )}

              {!isLoading &&
                !error &&
                paginatedData.map((row, index) => (
                  <tr
                    key={row.id}
                    className="border-b border-slate-100 hover:bg-slate-50 transition-colors"
                  >
                    <td className="px-4 py-3 text-center text-xs text-slate-400">
                      {(currentPage - 1) * ITEMS_PER_PAGE + index + 1}
                    </td>
                    <td className="px-4 py-3 text-sm font-medium text-slate-800 whitespace-nowrap">
                      {row.vehicle_number}
                    </td>
                    <td className="px-4 py-3 text-sm text-slate-700">
                      {row.driver_name ? (
                        <div className="flex items-center gap-2">
                          <span className="font-medium text-slate-800">{row.driver_name}</span>
                          <button
                            onClick={() => setAssignTarget(row)}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-[#1e3a5f]"
                            title="운전기사 변경"
                          >
                            <Pencil size={14} />
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-2">
                          <span className="inline-block rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-400">
                            미지정
                          </span>
                          <button
                            onClick={() => setAssignTarget(row)}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-[#1e3a5f]"
                            title="운전기사 배정"
                          >
                            <Pencil size={14} />
                          </button>
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-center">
                      <button
                        onClick={() => handleDelete(row)}
                        disabled={deletingId === row.id}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-red-50 hover:text-red-500 disabled:opacity-50"
                        title="차량 삭제"
                      >
                        {deletingId === row.id ? (
                          <RefreshCw size={15} className="animate-spin" />
                        ) : (
                          <Trash2 size={15} />
                        )}
                      </button>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>

        {/* ── 하단 페이지네이션 ── */}
        {!isLoading && !error && filteredData.length > 0 && (
          <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-4 py-3">
            <span className="text-sm text-slate-500">
              총 <span className="font-bold text-slate-700">{filteredData.length}</span>대 중{' '}
              {(currentPage - 1) * ITEMS_PER_PAGE + 1}-
              {Math.min(currentPage * ITEMS_PER_PAGE, filteredData.length)} 표시
            </span>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                disabled={currentPage === 1}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-100 disabled:opacity-50"
              >
                <ChevronLeft size={16} />
              </button>
              <span className="text-sm font-medium text-slate-700">
                {currentPage} / {totalPages}
              </span>
              <button
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                disabled={currentPage === totalPages}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-100 disabled:opacity-50"
              >
                <ChevronRight size={16} />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* ── 차량 단건 추가 모달 ── */}
      {isAddOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          onClick={() => !adding && setIsAddOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="차량 추가"
        >
          <div
            className="relative w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900">차량 추가</h2>
              <button
                onClick={() => !adding && setIsAddOpen(false)}
                className="flex h-8 w-8 items-center justify-center rounded-full text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
                aria-label="닫기"
              >
                <X size={18} />
              </button>
            </div>

            <label className="mb-1.5 block text-sm font-semibold text-slate-700">
              차량번호
            </label>
            <input
              type="text"
              value={newVehicleNumber}
              autoFocus
              onChange={(e) => setNewVehicleNumber(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229) {
                  handleAddVehicle()
                }
              }}
              placeholder="예: 12가 3456"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-800 outline-none placeholder:text-slate-400 focus:border-[#1e3a5f] focus:ring-2 focus:ring-[#1e3a5f]/20 transition-colors"
            />

            {addError && <p className="mt-2 text-xs text-red-500">{addError}</p>}

            <div className="mt-5 flex justify-end gap-2">
              <button
                onClick={() => setIsAddOpen(false)}
                disabled={adding}
                className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50"
              >
                취소
              </button>
              <button
                onClick={handleAddVehicle}
                disabled={adding}
                className="rounded-lg bg-[#1e3a5f] px-5 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#162d4a] disabled:opacity-60 active:bg-[#0f2035]"
              >
                {adding ? '추가 중...' : '추가'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── 엑셀 대량 등록 모달 ── */}
      {isExcelOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          onClick={resetExcelModal}
          role="dialog"
          aria-modal="true"
          aria-label="엑셀로 차량 추가"
        >
          <div
            className="relative w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* 모달 헤더 */}
            <div className="mb-5 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <FileSpreadsheet size={20} className="text-emerald-600" />
                <h2 className="text-base font-bold text-slate-900">엑셀로 차량 추가</h2>
              </div>
              <button
                onClick={resetExcelModal}
                disabled={bulkUploading}
                className="flex h-8 w-8 items-center justify-center rounded-full text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 disabled:opacity-40"
                aria-label="닫기"
              >
                <X size={18} />
              </button>
            </div>

            {/* 1단계: 양식 다운로드 */}
            <div className="mb-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
              <p className="mb-2 text-sm font-semibold text-slate-700">1단계. 양식 다운로드</p>
              <p className="mb-3 text-xs text-slate-500">
                아래 버튼으로 엑셀 양식을 다운로드한 후, &apos;차량번호&apos; 컬럼에 차량번호를 입력하세요.
              </p>
              <button
                onClick={handleDownloadTemplate}
                className="inline-flex items-center gap-2 rounded-lg border border-emerald-200 bg-white px-4 py-2 text-sm font-semibold text-emerald-700 transition-colors hover:bg-emerald-50"
              >
                <Download size={15} />
                양식 다운로드 (.xlsx)
              </button>
            </div>

            {/* 2단계: 파일 업로드 */}
            <div className="mb-4">
              <p className="mb-2 text-sm font-semibold text-slate-700">2단계. 파일 업로드</p>

              {/* 드래그 앤 드롭 영역 */}
              <div
                onDragOver={(e) => { e.preventDefault(); setIsDragOver(true) }}
                onDragLeave={() => setIsDragOver(false)}
                onDrop={handleDrop}
                onClick={() => !bulkUploading && fileInputRef.current?.click()}
                className={`flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-6 py-8 text-center transition-colors ${
                  isDragOver
                    ? 'border-emerald-400 bg-emerald-50'
                    : 'border-slate-200 bg-slate-50 hover:border-emerald-300 hover:bg-emerald-50/50'
                } ${bulkUploading ? 'pointer-events-none opacity-60' : ''}`}
              >
                <Upload size={28} className={isDragOver ? 'text-emerald-500' : 'text-slate-400'} />
                <p className="text-sm font-medium text-slate-600">
                  파일을 드래그하거나 클릭하여 선택
                </p>
                <p className="text-xs text-slate-400">.xlsx, .xls, .csv 지원</p>
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                className="hidden"
                onChange={handleFileChange}
              />
            </div>

            {/* 업로드 진행 중 */}
            {bulkUploading && bulkProgress && (
              <div className="mb-4 rounded-xl border border-blue-100 bg-blue-50 px-4 py-3">
                <p className="mb-1.5 text-sm font-semibold text-blue-700">
                  등록 중... ({bulkProgress.done.toLocaleString()} / {bulkProgress.total.toLocaleString()}건 완료)
                </p>
                <div className="h-2 w-full overflow-hidden rounded-full bg-blue-100">
                  <div
                    className="h-2 rounded-full bg-blue-500 transition-all duration-300"
                    style={{
                      width: `${Math.round((bulkProgress.done / bulkProgress.total) * 100)}%`,
                    }}
                  />
                </div>
              </div>
            )}

            {bulkUploading && !bulkProgress && (
              <div className="mb-4 flex items-center gap-2 rounded-xl border border-blue-100 bg-blue-50 px-4 py-3">
                <RefreshCw size={15} className="animate-spin text-blue-500" />
                <p className="text-sm text-blue-700">파일을 분석하는 중입니다...</p>
              </div>
            )}

            {/* 성공 메시지 */}
            {bulkResult && (
              <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3">
                <p className="text-sm font-semibold text-emerald-700">{bulkResult}</p>
              </div>
            )}

            {/* 오류 메시지 */}
            {bulkError && (
              <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3">
                <p className="text-sm font-semibold text-red-600">{bulkError}</p>
              </div>
            )}

            {/* 하단 버튼 */}
            <div className="flex justify-end">
              <button
                onClick={resetExcelModal}
                disabled={bulkUploading}
                className="rounded-lg border border-slate-200 bg-white px-5 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50"
              >
                {bulkResult ? '완료' : '닫기'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── 운전기사 배정 모달 ── */}
      {assignTarget && (
        <DriverAssignModal
          vehicle={assignTarget}
          onClose={() => setAssignTarget(null)}
          onAssigned={() => mutate()}
        />
      )}
    </div>
  )
}
