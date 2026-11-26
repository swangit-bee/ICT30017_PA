// Cloudinary menu image uploader with validation and progress reporting.
const MENU_IMAGE_MAX_BYTES = 3 * 1024 * 1024;
const MENU_IMAGE_ALLOWED_TYPES = new Set(['image/jpeg','image/png','image/webp']);

async function uploadImageToCloudinary(file,onProgress){
  if(!(file instanceof File))throw new Error('Choose an image file to upload.');
  if(!MENU_IMAGE_ALLOWED_TYPES.has(String(file.type||'').toLowerCase()))throw new Error('Only JPG, PNG, and WEBP images are supported.');
  if(file.size>MENU_IMAGE_MAX_BYTES)throw new Error('Image must be 3 MB or smaller.');
  if(!file.size)throw new Error('The selected image is empty.');
  if(typeof CLOUDINARY_CLOUD_NAME==='undefined'||typeof CLOUDINARY_UPLOAD_PRESET==='undefined')throw new Error('Cloudinary upload configuration is missing.');

  const formData=new FormData();
  formData.append('file',file);
  formData.append('upload_preset',CLOUDINARY_UPLOAD_PRESET);
  formData.append('tags','m-coffee,menu-item');

  return new Promise((resolve,reject)=>{
    const xhr=new XMLHttpRequest();
    xhr.open('POST','https://api.cloudinary.com/v1_1/'+CLOUDINARY_CLOUD_NAME+'/image/upload');
    xhr.timeout=60000;
    xhr.upload.addEventListener('progress',event=>{
      if(event.lengthComputable&&typeof onProgress==='function'){
        onProgress(Math.min(100,Math.round((event.loaded/event.total)*100)));
      }
    });
    xhr.addEventListener('load',()=>{
      let result={};
      try{result=JSON.parse(xhr.responseText||'{}');}catch(_){reject(new Error('Cloudinary returned an invalid response.'));return;}
      if(xhr.status<200||xhr.status>=300){reject(new Error(result.error?.message||'Cloudinary upload failed (HTTP '+xhr.status+').'));return;}
      const secureUrl=String(result.secure_url||'');
      if(!/^https:\/\/res\.cloudinary\.com\//i.test(secureUrl)){reject(new Error('Cloudinary did not return a valid HTTPS image URL.'));return;}
      if(typeof onProgress==='function')onProgress(100);
      resolve(secureUrl);
    });
    xhr.addEventListener('error',()=>reject(new Error('Network error while uploading image. Please try again.')));
    xhr.addEventListener('timeout',()=>reject(new Error('Image upload timed out. Please try again.')));
    xhr.addEventListener('abort',()=>reject(new Error('Image upload was cancelled.')));
    xhr.send(formData);
  });
}

function getOptimizedCloudinaryUrl(imageUrl,transformations={}){
  if(!imageUrl||!/^https:\/\/res\.cloudinary\.com\//i.test(imageUrl))return imageUrl||'';
  const {width=900,height=900,quality='auto',format='auto'}=transformations;
  const parts=imageUrl.split('/upload/');
  if(parts.length!==2)return imageUrl;
  const transform='w_'+width+',h_'+height+',q_'+quality+',f_'+format+',c_limit';
  return parts[0]+'/upload/'+transform+'/'+parts[1];
}
console.info('[Cloudinary Uploader] Initialized with JPG/PNG/WEBP validation and 3 MB limit.');
