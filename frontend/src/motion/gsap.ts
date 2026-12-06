import { useGSAP } from '@gsap/react';
import { DrawSVGPlugin } from 'gsap/DrawSVGPlugin';
import { Flip } from 'gsap/Flip';
import { gsap } from 'gsap';

gsap.registerPlugin(useGSAP, Flip, DrawSVGPlugin);

export { gsap, useGSAP, Flip };
