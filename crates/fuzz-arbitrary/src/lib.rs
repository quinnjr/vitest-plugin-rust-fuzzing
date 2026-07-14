use arbitrary::{Arbitrary, Unstructured};
use napi::bindgen_prelude::Buffer;
use napi_derive::napi;
use serde::Deserialize;
use serde_json::Value;

#[derive(Debug, Clone, Deserialize)]
#[serde(tag = "type", rename_all = "lowercase")]
pub enum Spec {
    I32,
    U8,
    U32,
    F64,
    Bool,
    String,
    Array { inner: Box<Spec> },
    Option { inner: Box<Spec> },
    Tuple { items: Vec<Spec> },
}

pub fn generate_value(u: &mut Unstructured, spec: &Spec) -> arbitrary::Result<Value> {
    Ok(match spec {
        Spec::I32 => Value::from(i32::arbitrary(u)?),
        Spec::U8 => Value::from(u8::arbitrary(u)?),
        Spec::U32 => Value::from(u32::arbitrary(u)?),
        Spec::F64 => {
            let f = f64::arbitrary(u)?;
            serde_json::Number::from_f64(if f.is_finite() { f } else { 0.0 })
                .map(Value::Number)
                .unwrap_or(Value::from(0.0))
        }
        Spec::Bool => Value::from(bool::arbitrary(u)?),
        Spec::String => Value::from(String::arbitrary(u)?),
        Spec::Array { inner } => {
            let len = u.arbitrary_len::<u8>()?.min(32);
            let mut items = Vec::with_capacity(len);
            for _ in 0..len {
                items.push(generate_value(u, inner)?);
            }
            Value::from(items)
        }
        Spec::Option { inner } => {
            if bool::arbitrary(u)? {
                generate_value(u, inner)?
            } else {
                Value::Null
            }
        }
        Spec::Tuple { items } => {
            let mut values = Vec::with_capacity(items.len());
            for item in items {
                values.push(generate_value(u, item)?);
            }
            Value::from(values)
        }
    })
}

pub fn generate_values(bytes: &[u8], specs: &[Spec]) -> arbitrary::Result<Vec<Value>> {
    let mut u = Unstructured::new(bytes);
    specs.iter().map(|spec| generate_value(&mut u, spec)).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn generates_bool_from_bytes() {
        let bytes = [1u8];
        let values = generate_values(&bytes, &[Spec::Bool]).unwrap();
        assert_eq!(values, vec![Value::from(true)]);
    }

    #[test]
    fn generates_i32_and_string() {
        let bytes = [0u8; 32];
        let values = generate_values(&bytes, &[Spec::I32, Spec::String]).unwrap();
        assert_eq!(values.len(), 2);
        assert!(values[0].is_number());
        assert!(values[1].is_string());
    }

    #[test]
    fn generates_array_of_bool() {
        let bytes = [1u8; 16];
        let values =
            generate_values(&bytes, &[Spec::Array { inner: Box::new(Spec::Bool) }]).unwrap();
        assert!(values[0].is_array());
    }

    #[test]
    fn generates_option_and_tuple() {
        let bytes = [1u8; 16];
        let values = generate_values(
            &bytes,
            &[
                Spec::Option { inner: Box::new(Spec::U8) },
                Spec::Tuple { items: vec![Spec::Bool, Spec::I32] },
            ],
        )
        .unwrap();
        assert!(values[0].is_null() || values[0].is_number());
        assert!(values[1].is_array());
    }
}

#[napi]
pub fn generate(bytes: Buffer, specs_json: String) -> napi::Result<String> {
    let specs: Vec<Spec> = serde_json::from_str(&specs_json)
        .map_err(|e| napi::Error::from_reason(format!("invalid specs JSON: {e}")))?;
    let values = generate_values(bytes.as_ref(), &specs)
        .map_err(|e| napi::Error::from_reason(format!("arbitrary generation failed: {e}")))?;
    serde_json::to_string(&values)
        .map_err(|e| napi::Error::from_reason(format!("failed to serialize values: {e}")))
}
