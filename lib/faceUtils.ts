import * as faceapi from 'face-api.js'

export const calculateEAR = (landmarks: faceapi.FaceLandmarks68): number => {
  // Left eye landmarks (36-41)
  const leftEye = [
    landmarks.getLeftEye()[0], // p1
    landmarks.getLeftEye()[1], // p2
    landmarks.getLeftEye()[2], // p3
    landmarks.getLeftEye()[3], // p4
    landmarks.getLeftEye()[4], // p5
    landmarks.getLeftEye()[5], // p6
  ]

  // Right eye landmarks (42-47)
  const rightEye = [
    landmarks.getRightEye()[0], // p1
    landmarks.getRightEye()[1], // p2
    landmarks.getRightEye()[2], // p3
    landmarks.getRightEye()[3], // p4
    landmarks.getRightEye()[4], // p5
    landmarks.getRightEye()[5], // p6
  ]

  const calculateEyeEAR = (eye: any[]) => {
    // EAR = (||p2-p6|| + ||p3-p5||) / (2||p1-p4||)
    const p1 = eye[0]
    const p2 = eye[1]
    const p3 = eye[2]
    const p4 = eye[3]
    const p5 = eye[4]
    const p6 = eye[5]

    const dist1 = Math.sqrt(Math.pow(p2.x - p6.x, 2) + Math.pow(p2.y - p6.y, 2))
    const dist2 = Math.sqrt(Math.pow(p3.x - p5.x, 2) + Math.pow(p3.y - p5.y, 2))
    const dist3 = Math.sqrt(Math.pow(p1.x - p4.x, 2) + Math.pow(p1.y - p4.y, 2))

    return (dist1 + dist2) / (2 * dist3)
  }

  const leftEAR = calculateEyeEAR(leftEye)
  const rightEAR = calculateEyeEAR(rightEye)

  return (leftEAR + rightEAR) / 2
}

export const loadFaceApiModels = async (): Promise<void> => {
  await Promise.all([
    faceapi.nets.ssdMobilenetv1.loadFromUri('/models'),
    faceapi.nets.faceLandmark68Net.loadFromUri('/models'),
    faceapi.nets.faceRecognitionNet.loadFromUri('/models'),
  ])
}