/** Square and small, so a whole roster of photos is quick to sync and works offline. */
export const PHOTO_SIZE = 240
const MAX_LENGTH = 60_000

export const isPhoto = (v: unknown): v is string =>
  typeof v === 'string' && v.length <= MAX_LENGTH && /^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(v)

/** Crops the middle of a picture to a small square, on this device. */
export async function readPhoto(file: File): Promise<string> {
  let image: ImageBitmap
  try {
    image = await createImageBitmap(file)
  } catch {
    throw new Error('That file is not a picture this device can open.')
  }
  const side = Math.min(image.width, image.height)
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = PHOTO_SIZE
  // Portraits keep the top, where the face is.
  canvas.getContext('2d')!.drawImage(image, (image.width - side) / 2, 0, side, side, 0, 0, PHOTO_SIZE, PHOTO_SIZE)
  image.close()
  const photo = canvas.toDataURL('image/jpeg', 0.82)
  if (!isPhoto(photo)) throw new Error('That picture could not be made small enough.')
  return photo
}
