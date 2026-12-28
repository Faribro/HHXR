"use client";

import React from "react";
import styles from "./AnimatedVisionEye.module.css";

interface AnimatedVisionEyeProps {
  active?: boolean;
}

/**
 * Miniature 22px x 22px pure-CSS animated eye icon (no JS timers, no rAF).
 * Blinks and glances smoothly inside the PM-only "Medical Files" button.
 */
export function AnimatedVisionEye({ active = false }: AnimatedVisionEyeProps) {
  return (
    <span
      aria-hidden="true"
      data-testid="animated-vision-eye"
      className={`${styles.socket} ${active ? styles.socketActive : ""}`}
    >
      <span className={styles.sclera}>
        <span className={styles.iris}>
          <span className={styles.pupil}>
            <span className={styles.shine} />
          </span>
        </span>
        <span className={styles.eyelidMask}>
          <span className={styles.eyelid} />
        </span>
      </span>
    </span>
  );
}
