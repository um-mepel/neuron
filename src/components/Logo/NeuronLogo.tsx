import { useMemo } from "react";

interface NeuronLogoProps {
  size?: number;
  animated?: boolean;
  className?: string;
}

interface Spike {
  rotateX: number;
  rotateY: number;
  rotateZ: number;
  length: number;
  delay: number;
  color: string;
}

const COLORS = [
  "#00e5ff",
  "#e040fb",
  "#89b4fa",
  "#64ffda",
  "#b388ff",
  "#76ff03",
  "#ffab00",
  "#ff5252",
];

export function NeuronLogo({ size = 48, animated = true, className = "" }: NeuronLogoProps) {
  const spikes = useMemo(() => {
    const result: Spike[] = [];
    const count = 24;

    // Fibonacci sphere distribution for even spacing
    const goldenAngle = Math.PI * (3 - Math.sqrt(5));

    for (let i = 0; i < count; i++) {
      const theta = goldenAngle * i;
      const phi = Math.acos(1 - (2 * (i + 0.5)) / count);

      const x = Math.sin(phi) * Math.cos(theta);
      const y = Math.sin(phi) * Math.sin(theta);
      const z = Math.cos(phi);

      const rotateY = Math.atan2(x, z) * (180 / Math.PI);
      const rotateX = -Math.asin(y) * (180 / Math.PI);

      const length = 0.3 + Math.random() * 0.4;
      const delay = (i / count) * 2;

      result.push({
        rotateX,
        rotateY,
        rotateZ: 0,
        length,
        delay,
        color: COLORS[i % COLORS.length],
      });
    }
    return result;
  }, []);

  const half = size / 2;

  return (
    <div
      className={`relative ${className}`}
      style={{
        width: size,
        height: size,
        perspective: size * 3,
      }}
    >
      <div
        className="absolute inset-0"
        style={{
          transformStyle: "preserve-3d",
          animation: animated ? "neuron-spin 8s linear infinite" : undefined,
        }}
      >
        {/* Central core */}
        <div
          className="absolute rounded-full"
          style={{
            width: size * 0.12,
            height: size * 0.12,
            left: half - size * 0.06,
            top: half - size * 0.06,
            background: "radial-gradient(circle, #fff 0%, #89b4fa 40%, transparent 70%)",
            boxShadow: "0 0 12px 4px rgba(137, 180, 250, 0.5)",
            transform: "translateZ(0px)",
          }}
        />

        {/* Spikes radiating outward */}
        {spikes.map((spike, i) => {
          const spikeLength = size * spike.length;
          return (
            <div
              key={i}
              className="absolute"
              style={{
                left: half,
                top: half,
                width: 0,
                height: 0,
                transformStyle: "preserve-3d",
                transform: `rotateY(${spike.rotateY}deg) rotateX(${spike.rotateX}deg)`,
              }}
            >
              {/* The line itself */}
              <div
                style={{
                  position: "absolute",
                  width: 1.5,
                  height: spikeLength,
                  left: -0.75,
                  bottom: 0,
                  background: `linear-gradient(to top, ${spike.color}, transparent)`,
                  transformOrigin: "bottom center",
                  transform: "translateZ(0px)",
                  opacity: 0.8,
                  animation: animated
                    ? `spike-pulse ${1.5 + spike.delay * 0.3}s ease-in-out ${spike.delay}s infinite alternate`
                    : undefined,
                }}
              />
              {/* Tip glow */}
              <div
                className="absolute rounded-full"
                style={{
                  width: 3,
                  height: 3,
                  left: -1.5,
                  bottom: spikeLength - 1.5,
                  backgroundColor: spike.color,
                  boxShadow: `0 0 6px 2px ${spike.color}80`,
                  transform: "translateZ(0px)",
                  animation: animated
                    ? `tip-glow ${1.5 + spike.delay * 0.3}s ease-in-out ${spike.delay}s infinite alternate`
                    : undefined,
                }}
              />
            </div>
          );
        })}
      </div>

      <style>{`
        @keyframes neuron-spin {
          0% { transform: rotateY(0deg) rotateX(15deg); }
          100% { transform: rotateY(360deg) rotateX(15deg); }
        }
        @keyframes spike-pulse {
          0% { opacity: 0.4; transform: scaleY(0.85) translateZ(0px); }
          100% { opacity: 1; transform: scaleY(1.1) translateZ(0px); }
        }
        @keyframes tip-glow {
          0% { opacity: 0.3; transform: scale(0.6) translateZ(0px); }
          100% { opacity: 1; transform: scale(1.3) translateZ(0px); }
        }
      `}</style>
    </div>
  );
}
