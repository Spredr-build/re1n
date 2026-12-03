//! The natural logarithm as fdlibm computes it, which is the one V8 uses for `Math.log`. The system's `ln` can differ in
//! the last bit, and a last bit is enough to swap two pieces with the same score; with this one, scores are the ones
//! Rein's numbers were measured with.

// fdlibm's constants, by their bits.
const LN2_HI: f64 = f64::from_bits(0x3fe6_2e42_fee0_0000);
const LN2_LO: f64 = f64::from_bits(0x3dea_39ef_3579_3c76);
const LG1: f64 = f64::from_bits(0x3fe5_5555_5555_5593);
const LG2: f64 = f64::from_bits(0x3fd9_9999_9997_fa04);
const LG3: f64 = f64::from_bits(0x3fd2_4924_9422_9359);
const LG4: f64 = f64::from_bits(0x3fcc_71c5_1d8e_78af);
const LG5: f64 = f64::from_bits(0x3fc7_4664_96cb_03de);
const LG6: f64 = f64::from_bits(0x3fc3_9a09_d078_c69f);
const LG7: f64 = f64::from_bits(0x3fc2_f112_df3e_5244);
const THIRD: f64 = 1.0 / 3.0;

#[allow(
    clippy::cast_possible_truncation,
    clippy::cast_possible_wrap,
    clippy::cast_sign_loss,
    clippy::many_single_char_names,
    reason = "fdlibm's own words and names, so it can be read line by line against it"
)]
pub(crate) fn ln(x: f64) -> f64 {
    if !(x.is_normal() && x > 0.0) {
        return x.ln();
    }
    let bits = x.to_bits();
    let mut high = (bits >> 32) as i32;
    let low = bits & 0xffff_ffff;
    let mut k = (high >> 20) - 1023;
    high &= 0x000f_ffff;
    let i = (high + 0x95f64) & 0x0010_0000;
    let x = f64::from_bits((u64::from((high | (i ^ 0x3ff0_0000)) as u32) << 32) | low);
    k += i >> 20;
    let f = x - 1.0;
    let dk = f64::from(k);

    if (0x000f_ffff & (2 + high)) < 3 {
        if f == 0.0 {
            return if k == 0 { 0.0 } else { dk * LN2_HI + dk * LN2_LO };
        }
        let r = f * f * (0.5 - THIRD * f);
        return if k == 0 { f - r } else { dk * LN2_HI - ((r - dk * LN2_LO) - f) };
    }

    let s = f / (2.0 + f);
    let z = s * s;
    let w = z * z;
    let t1 = w * (LG2 + w * (LG4 + w * LG6));
    let t2 = z * (LG1 + w * (LG3 + w * (LG5 + w * LG7)));
    let r = t2 + t1;
    if ((high - 0x6147a) | (0x6b851 - high)) > 0 {
        let half_square = 0.5 * f * f;
        if k == 0 {
            f - (half_square - s * (half_square + r))
        } else {
            dk * LN2_HI - ((half_square - (s * (half_square + r) + dk * LN2_LO)) - f)
        }
    } else if k == 0 {
        f - s * (f - r)
    } else {
        dk * LN2_HI - ((s * (f - r) - dk * LN2_LO) - f)
    }
}

#[cfg(test)]
mod tests {
    use super::ln;

    #[test]
    fn agrees_with_the_system_to_the_last_bit_or_one_off() {
        for step in 1..20_000 {
            let x = 1.0 + f64::from(step) * 0.0137;
            let ours = ln(x).to_bits();
            let theirs = x.ln().to_bits();
            assert!(ours.abs_diff(theirs) <= 1, "ln({x}): {} against {}", ln(x), x.ln());
        }
        assert_eq!(ln(1.0).to_bits(), 0.0f64.to_bits());
    }
}
