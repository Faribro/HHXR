"use client";

import { useState } from "react";
import { parseAndUploadBulkTBData } from "@/actions/bulk-upload";
import { UploadCloud, FileSpreadsheet, AlertTriangle, CheckCircle, Loader2 } from "lucide-react";
import * as XLSX from "xlsx"; // Assuming XLSX is installed from previous phase
import { useSession } from "next-auth/react";

export default function BulkUploadModule() {
    const { data: session } = useSession();
    const [file, setFile] = useState<File | null>(null);
    const [isUploading, setIsUploading] = useState(false);
    const [result, setResult] = useState<{ type: 'success' | 'error', msg: string } | null>(null);

    const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
        if (e.target.files && e.target.files[0]) {
            setFile(e.target.files[0]);
            setResult(null);
        }
    };

    const processUpload = async () => {
        if (!file) return;
        if (!session?.user?.id) {
            setResult({ type: 'error', msg: "Unauthorized. Missing session ID." });
            return;
        }

        setIsUploading(true);
        setResult(null);

        try {
            const reader = new FileReader();
            reader.onload = async (e) => {
                const data = new Uint8Array(e.target?.result as ArrayBuffer);
                const workbook = XLSX.read(data, { type: 'array' });
                const sheetName = workbook.SheetNames[0];
                const worksheet = workbook.Sheets[sheetName];

                // Convert Excel rows to JSON array
                const jsonData = XLSX.utils.sheet_to_json(worksheet, { defval: "" });

                if (jsonData.length === 0) {
                    setResult({ type: 'error', msg: "The uploaded file contains no data." });
                    setIsUploading(false);
                    return;
                }

                const response = await parseAndUploadBulkTBData(jsonData, session.user.id);

                if (response.success) {
                    setResult({ type: 'success', msg: response.message || "Data synced." });
                    setFile(null); // Clear on success
                } else {
                    setResult({ type: 'error', msg: response.error || "Upload failed." });
                }
                setIsUploading(false);
            };
            reader.readAsArrayBuffer(file);
        } catch (err) {
            console.error(err);
            setResult({ type: 'error', msg: "File parse error. Ensure it&apos;s a valid CSV/XLSX." });
            setIsUploading(false);
        }
    };

    return (
        <div className="space-y-6">
            <header className="border-b border-white/10 pb-6">
                <h1 className="text-3xl font-bold tracking-tight">Data Ingestion Engine</h1>
                <p className="text-gray-400 mt-1">TB Bulk Upload Module</p>
            </header>

            <div className="bg-white/5 backdrop-blur-xl border border-white/10 rounded-2xl p-8 max-w-3xl">

                <div className="border-2 border-dashed border-[#0284c7]/40 rounded-xl p-12 flex flex-col items-center text-center relative hover:bg-[#0284c7]/5 transition-colors group cursor-pointer">
                    <input
                        type="file"
                        accept=".csv, application/vnd.openxmlformats-officedocument.spreadsheetml.sheet, application/vnd.ms-excel"
                        onChange={handleFileUpload}
                        className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
                    />
                    <div className="w-20 h-20 bg-[#0284c7]/10 rounded-full flex items-center justify-center mb-6 group-hover:scale-110 transition-transform">
                        <FileSpreadsheet className="text-[#0284c7]" size={40} />
                    </div>
                    <h3 className="text-xl font-bold font-mono text-white mb-2">
                        {file ? file.name : "DROP CSV/XLSX TARGET HERE"}
                    </h3>
                    <p className="text-gray-400 font-mono text-sm">
                        {file ? `${(file.size / 1024).toFixed(2)} KB` : "Supports standard Alliance India legacy formats."}
                    </p>
                </div>

                {result && (
                    <div className={`mt-6 p-4 rounded-lg flex items-center gap-3 border font-mono text-sm ${result.type === 'error' ? 'bg-red-500/10 text-red-400 border-red-500/20' : 'bg-green-500/10 text-green-400 border-green-500/20'}`}>
                        {result.type === 'error' ? <AlertTriangle size={20} /> : <CheckCircle size={20} />}
                        <p>{result.msg}</p>
                    </div>
                )}

                <div className="mt-8 flex justify-end">
                    <button
                        onClick={processUpload}
                        disabled={!file || isUploading}
                        className="bg-[#0284c7] hover:bg-[#0369a1] text-white font-bold py-4 px-8 rounded-xl font-mono tracking-widest transition-all shadow-[0_0_20px_rgba(2,132,199,0.3)] disabled:opacity-50 flex items-center gap-3"
                    >
                        {isUploading ? <Loader2 className="animate-spin" size={20} /> : <UploadCloud size={20} />}
                        {isUploading ? "INGESTING SPREADSHEET..." : "COMMENCE BATCH UPLOAD"}
                    </button>
                </div>
            </div>
        </div>
    );
}
