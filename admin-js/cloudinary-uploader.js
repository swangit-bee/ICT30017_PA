// cloudinary-uploader.js

/**
 * Uploads an image to Cloudinary and returns the secure URL.
 * Uses an unsigned upload preset for security (no API secret needed).
 * @param {File} file - The image file to upload
 * @returns {Promise<string>} - The Cloudinary image URL
 */
async function uploadImageToCloudinary(file) {
  try {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('upload_preset', CLOUDINARY_UPLOAD_PRESET);
    
    // Optional: Add tags for organization
    formData.append('tags', 'm-coffee,menu-item');

    const response = await fetch(
      `https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD_NAME}/image/upload`,
      {
        method: 'POST',
        body: formData
      }
    );

    if (!response.ok) {
      throw new Error(`Upload failed with status ${response.status}`);
    }

    const result = await response.json();
    console.info('[Cloudinary] ✓ Image uploaded:', result.secure_url);
    
    // Return the secure URL
    return result.secure_url;
  } catch (error) {
    console.error('[Cloudinary] Error uploading image:', error.message);
    throw error;
  }
}

/**
 * Generates a Cloudinary URL with custom transformations.
 * This is useful for resizing, optimizing, and formatting images on-the-fly.
 * @param {string} imageUrl - The original Cloudinary URL
 * @param {object} transformations - Transformation options
 *   - width: number (resize width)
 *   - height: number (resize height)
 *   - quality: 'auto' or number (default: 'auto')
 *   - format: 'auto' or specific format like 'webp' (default: 'auto')
 * @returns {string} - Transformed URL
 */
function getOptimizedCloudinaryUrl(imageUrl, transformations = {}) {
  if (!imageUrl || !imageUrl.includes('cloudinary.com')) {
    return imageUrl; // Return as-is if not a Cloudinary URL
  }

  const { width = 900, height = 900, quality = 'auto', format = 'auto' } = transformations;

  // Transform the URL by inserting transformations before the filename
  // Example: https://res.cloudinary.com/cloud/image/upload/v123/filename.jpg
  //       -> https://res.cloudinary.com/cloud/image/upload/w_900,h_900,q_auto,f_auto/v123/filename.jpg

  const urlParts = imageUrl.split('/upload/');
  if (urlParts.length !== 2) return imageUrl;

  const transformationString = `w_${width},h_${height},q_${quality},f_${format},c_limit`;
  return `${urlParts[0]}/upload/${transformationString}/${urlParts[1]}`;
}

console.info('[Cloudinary Uploader] Initialized.');
