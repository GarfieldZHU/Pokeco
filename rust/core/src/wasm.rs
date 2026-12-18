//! Shared Wasm linear-memory buffer utilities (zero external dependencies).

/// Allocates a contiguous byte buffer of `len` bytes and returns its raw pointer.
///
/// # Safety
/// The caller must pair every allocation with `dealloc_bytes(ptr, len)`.
pub fn alloc_bytes(len: usize) -> *mut u8 {
    let mut buf = Vec::<u8>::with_capacity(len);
    let ptr = buf.as_mut_ptr();
    std::mem::forget(buf);
    ptr
}

/// Releases a byte buffer previously allocated with `alloc_bytes(len)`.
///
/// # Safety
/// `ptr` must have been returned by `alloc_bytes(len)` and not freed yet.
pub unsafe fn dealloc_bytes(ptr: *mut u8, len: usize) {
    if !ptr.is_null() {
        drop(Vec::from_raw_parts(ptr, 0, len));
    }
}

/// Reads a UTF-8 string slice from Wasm linear memory.
///
/// # Safety
/// `ptr` must be valid for reads of `len` bytes.
pub unsafe fn read_utf8<'a>(ptr: *const u8, len: usize) -> Result<&'a str, &'static str> {
    if ptr.is_null() && len > 0 {
        return Err("null pointer");
    }
    let slice = if len == 0 {
        &[]
    } else {
        std::slice::from_raw_parts(ptr, len)
    };
    std::str::from_utf8(slice).map_err(|_| "invalid utf-8")
}
