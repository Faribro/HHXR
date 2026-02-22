'use client'

import { useRef, useState, useEffect, useCallback } from 'react'
import Webcam from 'react-webcam'
import * as faceapi from 'face-api.js'
import { Eye, CheckCircle, AlertCircle, Brain } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { calculateEAR, loadFaceApiModels } from '@/lib/faceUtils'

interface NeuralFaceEnrollmentProps {
  onEnrollment: (descriptor: number[], imageData: string) => void
  onSkip?: () => void
}

export default function NeuralFaceEnrollment({ onEnrollment, onSkip }: NeuralFaceEnrollmentProps) {
  const webcamRef = useRef<Webcam>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [isEnrolling, setIsEnrolling] = useState(false)
  const [faceDetected, setFaceDetected] = useState(false)
  const [blinkDetected, setBlinkDetected] = useState(false)
  const [enrollmentComplete, setEnrollmentComplete] = useState(false)
  const [currentEAR, setCurrentEAR] = useState(0)
  const [status, setStatus] = useState('Loading neural networks...')
  const [descriptor, setDescriptor] = useState<number[] | null>(null)
  const [capturedImage, setCapturedImage] = useState<string | null>(null)

  const EAR_THRESHOLD = 0.25 // Blink detection threshold
  const BLINK_FRAMES = 3 // Consecutive frames below threshold

  const videoConstraints = {
    width: 640,
    height: 480,
    facingMode: 'user'
  }

  useEffect(() => {
    const initializeFaceApi = async () => {
      try {
        await loadFaceApiModels()
        setIsLoading(false)
        setStatus('Neural networks loaded. Position your face in the frame.')
      } catch (error) {
        console.error('Failed to load face-api models:', error)
        setStatus('Failed to load neural networks. Please refresh.')
      }
    }

    initializeFaceApi()
  }, [])

  const detectFace = useCallback(async () => {
    if (!webcamRef.current?.video || isLoading || enrollmentComplete) return

    const video = webcamRef.current.video
    const canvas = canvasRef.current

    if (!canvas || video.readyState !== 4) return

    const displaySize = { width: video.videoWidth, height: video.videoHeight }
    faceapi.matchDimensions(canvas, displaySize)

    try {
      const detection = await faceapi
        .detectSingleFace(video, new faceapi.SsdMobilenetv1Options())
        .withFaceLandmarks()
        .withFaceDescriptor()

      if (detection) {
        setFaceDetected(true)
        
        const landmarks = detection.landmarks
        const ear = calculateEAR(landmarks)
        setCurrentEAR(ear)

        // Clear canvas and draw detection
        const ctx = canvas.getContext('2d')
        if (ctx) {
          ctx.clearRect(0, 0, canvas.width, canvas.height)
          const resizedDetection = faceapi.resizeResults(detection, displaySize)
          faceapi.draw.drawDetections(canvas, [resizedDetection])
          faceapi.draw.drawFaceLandmarks(canvas, [resizedDetection])
        }

        // Blink detection
        if (ear < EAR_THRESHOLD && !blinkDetected) {
          setBlinkDetected(true)
          setStatus('Blink detected! Generating neural descriptor...')
          
          // Capture image and descriptor
          const imageData = webcamRef.current.getScreenshot()
          const descriptorArray = Array.from(detection.descriptor)
          
          setCapturedImage(imageData)
          setDescriptor(descriptorArray)
          setEnrollmentComplete(true)
          setStatus('Neural enrollment complete!')
        } else if (!blinkDetected) {
          setStatus('Face detected. Please blink to confirm liveness.')
        }
      } else {
        setFaceDetected(false)
        setStatus('No face detected. Position your face in the frame.')
        
        // Clear canvas
        const ctx = canvas.getContext('2d')
        if (ctx) {
          ctx.clearRect(0, 0, canvas.width, canvas.height)
        }
      }
    } catch (error) {
      console.error('Face detection error:', error)
    }
  }, [isLoading, enrollmentComplete, blinkDetected])

  useEffect(() => {
    if (!isLoading && !enrollmentComplete) {
      const interval = setInterval(detectFace, 100)
      return () => clearInterval(interval)
    }
  }, [detectFace, isLoading, enrollmentComplete])

  const handleConfirmEnrollment = () => {
    if (descriptor && capturedImage) {
      onEnrollment(descriptor, capturedImage)
    }
  }

  const handleRetry = () => {
    setBlinkDetected(false)
    setEnrollmentComplete(false)
    setDescriptor(null)
    setCapturedImage(null)
    setStatus('Position your face in the frame.')
  }

  return (
    <Card className="w-full max-w-2xl mx-auto">
      <CardHeader>
        <CardTitle className="text-xl font-semibold text-center text-gray-900 flex items-center justify-center gap-2">
          <Brain className="h-6 w-6 text-blue-600" />
          Neural Face Enrollment
        </CardTitle>
        <p className="text-sm text-gray-600 text-center">
          Advanced biometric security using 128-bit neural descriptors
        </p>
      </CardHeader>
      <CardContent className="space-y-6">
        <div className="relative flex justify-center">
          <div className="relative w-80 h-60 overflow-hidden rounded-lg border-2 border-blue-600">
            <Webcam
              ref={webcamRef}
              audio={false}
              screenshotFormat="image/jpeg"
              videoConstraints={videoConstraints}
              className="w-full h-full object-cover"
            />
            <canvas
              ref={canvasRef}
              className="absolute top-0 left-0 w-full h-full"
              style={{ pointerEvents: 'none' }}
            />
            
            {/* Status overlay */}
            <div className="absolute bottom-0 left-0 right-0 bg-black bg-opacity-75 text-white p-2">
              <div className="flex items-center justify-between text-sm">
                <div className="flex items-center gap-2">
                  {faceDetected ? (
                    <CheckCircle className="h-4 w-4 text-green-400" />
                  ) : (
                    <AlertCircle className="h-4 w-4 text-orange-400" />
                  )}
                  <span>Face: {faceDetected ? 'Detected' : 'Not Found'}</span>
                </div>
                <div className="flex items-center gap-2">
                  <Eye className="h-4 w-4" />
                  <span>EAR: {currentEAR.toFixed(3)}</span>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="text-center space-y-2">
          <div className={`flex items-center justify-center gap-2 text-sm font-medium ${
            enrollmentComplete ? 'text-green-700' : 
            blinkDetected ? 'text-blue-700' : 
            faceDetected ? 'text-orange-700' : 'text-gray-700'
          }`}>
            {enrollmentComplete ? (
              <CheckCircle className="h-4 w-4" />
            ) : blinkDetected ? (
              <Brain className="h-4 w-4" />
            ) : faceDetected ? (
              <Eye className="h-4 w-4" />
            ) : (
              <AlertCircle className="h-4 w-4" />
            )}
            <span>{status}</span>
          </div>
          
          {enrollmentComplete && descriptor && (
            <div className="text-xs text-gray-600">
              Neural descriptor: {descriptor.length} dimensions generated
            </div>
          )}
        </div>

        <div className="space-y-3">
          {enrollmentComplete && descriptor ? (
            <div className="space-y-3">
              <Button
                onClick={handleConfirmEnrollment}
                className="w-full h-12 bg-green-600 hover:bg-green-700 text-white font-semibold"
              >
                <CheckCircle className="mr-2 h-5 w-5" />
                Confirm Neural Enrollment
              </Button>
              <Button
                onClick={handleRetry}
                variant="outline"
                className="w-full h-12"
              >
                Retry Enrollment
              </Button>
            </div>
          ) : (
            <Button
              disabled={isLoading}
              className="w-full h-12 bg-blue-600 hover:bg-blue-700 text-white font-semibold cursor-default"
            >
              {isLoading ? (
                <>
                  <div className="animate-spin rounded-full h-5 w-5 border-b-2 border-white mr-2"></div>
                  Loading Neural Networks...
                </>
              ) : (
                <>
                  <Brain className="mr-2 h-5 w-5" />
                  Neural Analysis in Progress...
                </>
              )}
            </Button>
          )}
          
          {onSkip && (
            <Button
              onClick={onSkip}
              variant="ghost"
              className="w-full h-12 text-gray-600 hover:text-gray-800"
            >
              Skip Neural Enrollment
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  )
}