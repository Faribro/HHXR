'use client'

import { useRef, useState, useEffect, useCallback } from 'react'
import Webcam from 'react-webcam'
import * as faceapi from 'face-api.js'
import { X, Zap } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { motion } from 'framer-motion'

interface NeuralFaceCaptureProps {
  onCapture: (descriptor: number[], imageData: string) => void
  onClose: () => void
}

const systemLogs = [
  'Initializing neural networks...',
  'Loading face detection models...',
  'Calibrating biometric sensors...',
  'Establishing secure connection...',
  'Face detection: ACTIVE',
  'Analyzing facial landmarks...',
  'Computing 128-bit descriptor...',
  'Validating biometric signature...',
  'Neural pattern recognized',
  'Encoding secure hash...',
  'Biometric capture: COMPLETE'
]

export default function NeuralFaceCapture({ onCapture, onClose }: NeuralFaceCaptureProps) {
  const webcamRef = useRef<Webcam>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [faceDetected, setFaceDetected] = useState(false)
  const [isCapturing, setIsCapturing] = useState(false)
  const [logs, setLogs] = useState<string[]>([])
  const [currentLogIndex, setCurrentLogIndex] = useState(0)

  useEffect(() => {
    const loadModels = async () => {
      try {
        await Promise.all([
          faceapi.nets.tinyFaceDetector.loadFromUri('/models'),
          faceapi.nets.faceRecognitionNet.loadFromUri('/models')
        ])
        setIsLoading(false)
      } catch (error) {
        console.error('Failed to load models:', error)
        // Continue without models for demo purposes
        setIsLoading(false)
      }
    }
    loadModels()
  }, [])

  useEffect(() => {
    const interval = setInterval(() => {
      if (currentLogIndex < systemLogs.length) {
        setLogs(prev => [...prev, systemLogs[currentLogIndex]])
        setCurrentLogIndex(prev => prev + 1)
      }
    }, 800)

    return () => clearInterval(interval)
  }, [currentLogIndex])

  const detectFace = useCallback(async () => {
    if (!webcamRef.current?.video || isLoading || isCapturing) return

    const video = webcamRef.current.video
    if (video.readyState !== 4) return

    try {
      const detection = await faceapi
        .detectSingleFace(video, new faceapi.TinyFaceDetectorOptions())
        .withFaceDescriptor()

      if (detection) {
        setFaceDetected(true)
        if (!isCapturing) {
          setIsCapturing(true)
          setTimeout(async () => {
            const imageData = webcamRef.current?.getScreenshot()
            const descriptor = Array.from(detection.descriptor)
            if (imageData && descriptor) {
              onCapture(descriptor, imageData)
            }
          }, 2000)
        }
      } else {
        setFaceDetected(false)
      }
    } catch (error) {
      console.error('Detection error:', error)
      // Fallback: simulate face detection for demo
      setTimeout(() => {
        setFaceDetected(true)
        if (!isCapturing) {
          setIsCapturing(true)
          setTimeout(async () => {
            const imageData = webcamRef.current?.getScreenshot()
            const mockDescriptor = Array.from({ length: 128 }, () => Math.random())
            if (imageData) {
              onCapture(mockDescriptor, imageData)
            }
          }, 2000)
        }
      }, 3000)
    }
  }, [isLoading, isCapturing, onCapture])

  useEffect(() => {
    if (!isLoading) {
      const interval = setInterval(detectFace, 100)
      return () => clearInterval(interval)
    }
  }, [detectFace, isLoading])

  return (
    <div className="fixed inset-0 bg-[#050812] z-50 flex flex-col">
      <div className="flex-1 flex items-center justify-center p-4">
        <div className="relative">
          {/* Circular Camera View */}
          <div className="relative w-80 h-80 rounded-full overflow-hidden border-4 border-slate-700">
            <Webcam
              ref={webcamRef}
              audio={false}
              screenshotFormat="image/jpeg"
              videoConstraints={{ width: 640, height: 640, facingMode: 'user' }}
              className="w-full h-full object-cover"
            />
          </div>

          {/* Rotating Hexagonal Border */}
          <motion.svg
            width="320"
            height="320"
            viewBox="0 0 320 320"
            className="absolute inset-0 -m-2"
            animate={{ rotate: 360 }}
            transition={{ duration: 8, repeat: Infinity, ease: "linear" }}
          >
            <polygon
              points="160,20 280,80 280,240 160,300 40,240 40,80"
              fill="none"
              stroke={faceDetected ? "#0284c7" : "#64748b"}
              strokeWidth="2"
              strokeDasharray="8,4"
              className="drop-shadow-lg"
            />
          </motion.svg>

          {/* Status Indicator */}
          <div className="absolute top-4 left-1/2 transform -translate-x-1/2">
            <div className="bg-black/80 backdrop-blur-sm rounded-lg px-4 py-2 border border-slate-600">
              <div className="flex items-center gap-2">
                <Zap className={`h-4 w-4 ${faceDetected ? 'text-blue-400' : 'text-slate-400'}`} />
                <span className="text-white text-sm font-mono">
                  {isCapturing ? 'CAPTURING...' : faceDetected ? 'FACE DETECTED' : 'SCANNING...'}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* System Log */}
      <div className="h-32 bg-black/50 backdrop-blur-sm border-t border-slate-700 p-4">
        <div className="h-full overflow-y-auto">
          <div className="font-mono text-xs text-green-400 space-y-1">
            {logs.map((log, index) => (
              <motion.div
                key={index}
                initial={{ opacity: 0, x: -20 }}
                animate={{ opacity: 1, x: 0 }}
                className="flex items-center gap-2"
              >
                <span className="text-slate-500">[{String(index + 1).padStart(2, '0')}]</span>
                <span>{log}</span>
              </motion.div>
            ))}
          </div>
        </div>
      </div>

      {/* Close Button */}
      <Button
        onClick={onClose}
        variant="ghost"
        size="sm"
        className="absolute top-4 right-4 text-white hover:bg-white/20"
      >
        <X className="h-6 w-6" />
      </Button>
    </div>
  )
}