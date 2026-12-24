// c:\Users\ADMIN\Downloads\ForTunoShop\src-tauri\src\crypto.rs
// Language: Rust | Runtime: Windows DPAPI (fallback base64) | Target: API Key Protection
use base64::{engine::general_purpose::STANDARD as B64, Engine};

#[cfg(windows)]
mod win_dpapi {
    use std::ptr;
    use windows_sys::Win32::Foundation::LocalFree;
    use windows_sys::Win32::Security::Cryptography::{
        CryptProtectData, CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
    };

    const ENTROPY: &[u8] = b"TunoShopSniper.DPAPI.v1";

    pub fn protect(plaintext: &[u8]) -> Result<Vec<u8>, String> {
        let mut input = CRYPT_INTEGER_BLOB {
            cbData: u32::try_from(plaintext.len()).map_err(|_| "Input too large".to_string())?,
            pbData: plaintext.as_ptr() as *mut u8,
        };
        let mut entropy = CRYPT_INTEGER_BLOB {
            cbData: ENTROPY.len() as u32,
            pbData: ENTROPY.as_ptr() as *mut u8,
        };
        let mut output = CRYPT_INTEGER_BLOB {
            cbData: 0,
            pbData: ptr::null_mut(),
        };
        let ok = unsafe {
            CryptProtectData(
                &mut input,
                ptr::null(),
                &mut entropy,
                ptr::null_mut(),
                ptr::null_mut(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut output,
            )
        };
        if ok == 0 {
            return Err("DPAPI CryptProtectData failed".to_string());
        }
        let result = if output.pbData.is_null() {
            Vec::new()
        } else {
            let slice = unsafe { std::slice::from_raw_parts(output.pbData, output.cbData as usize) };
            let copied = slice.to_vec();
            unsafe {
                LocalFree(output.pbData as _);
            }
            copied
        };
        Ok(result)
    }

    pub fn unprotect(ciphertext: &[u8]) -> Result<Vec<u8>, String> {
        let mut input = CRYPT_INTEGER_BLOB {
            cbData: u32::try_from(ciphertext.len()).map_err(|_| "Ciphertext too large".to_string())?,
            pbData: ciphertext.as_ptr() as *mut u8,
        };
        let mut entropy = CRYPT_INTEGER_BLOB {
            cbData: ENTROPY.len() as u32,
            pbData: ENTROPY.as_ptr() as *mut u8,
        };
        let mut output = CRYPT_INTEGER_BLOB {
            cbData: 0,
            pbData: ptr::null_mut(),
        };
        let ok = unsafe {
            CryptUnprotectData(
                &mut input,
                ptr::null_mut(),
                &mut entropy,
                ptr::null_mut(),
                ptr::null_mut(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut output,
            )
        };
        if ok == 0 {
            return Err("DPAPI CryptUnprotectData failed".to_string());
        }
        let result = if output.pbData.is_null() {
            Vec::new()
        } else {
            let slice = unsafe { std::slice::from_raw_parts(output.pbData, output.cbData as usize) };
            let copied = slice.to_vec();
            unsafe {
                LocalFree(output.pbData as _);
            }
            copied
        };
        Ok(result)
    }
}

pub fn encrypt_secret(secret: &str) -> Result<String, String> {
    #[cfg(windows)]
    {
        let protected = win_dpapi::protect(secret.as_bytes())?;
        Ok(format!("dpapi:{}", B64.encode(protected)))
    }
    #[cfg(not(windows))]
    {
        Ok(format!("b64:{}", B64.encode(secret.as_bytes())))
    }
}

pub fn decrypt_secret(stored: &str) -> Result<String, String> {
    if let Some(rest) = stored.strip_prefix("dpapi:") {
        #[cfg(windows)]
        {
            let raw = B64.decode(rest).map_err(|e| format!("Base64 decode failed: {e}"))?;
            let plain = win_dpapi::unprotect(&raw)?;
            return String::from_utf8(plain).map_err(|e| format!("UTF-8 decode failed: {e}"));
        }
        #[cfg(not(windows))]
        {
            let _ = rest;
            return Err("DPAPI secret cannot be decrypted on non-Windows host".to_string());
        }
    }
    if let Some(rest) = stored.strip_prefix("b64:") {
        let raw = B64.decode(rest).map_err(|e| format!("Base64 decode failed: {e}"))?;
        return String::from_utf8(raw).map_err(|e| format!("UTF-8 decode failed: {e}"));
    }
    Ok(stored.to_string())
}

pub fn key_prefix(key: &str) -> String {
    let trimmed = key.trim();
    if trimmed.len() <= 14 {
        trimmed.to_string()
    } else {
        format!("{}...{}", &trimmed[..10], &trimmed[trimmed.len() - 4..])
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn roundtrip_secret() {
        let raw = "tuno_live_secret_key_1234567890abcdef";
        let enc = encrypt_secret(raw).expect("encrypt");
        assert_ne!(enc, raw);
        let dec = decrypt_secret(&enc).expect("decrypt");
        assert_eq!(dec, raw);
    }
}
