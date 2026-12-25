package com.reyansh.musify;

import androidx.media3.common.C;
import androidx.media3.common.audio.AudioProcessor;
import androidx.media3.common.audio.BaseAudioProcessor;
import androidx.media3.common.util.UnstableApi;
import java.nio.ByteBuffer;
import java.util.ArrayList;
import java.util.List;

@UnstableApi
final class PlaybackEqualizer extends BaseAudioProcessor {
    private static final int[] FREQUENCIES = {60, 170, 310, 600, 1000, 3000, 6000, 12000, 14000, 16000};
    private final List<Band> bands = new ArrayList<>();
    private volatile double[] gains = new double[FREQUENCIES.length];
    void setGains(double[] values) { gains = values.clone(); }

    @Override protected AudioFormat onConfigure(AudioFormat input) throws AudioProcessor.UnhandledAudioFormatException {
        if (input.encoding != C.ENCODING_PCM_16BIT) throw new UnhandledAudioFormatException(input);
        return input;
    }

    @Override protected void onFlush(AudioProcessor.StreamMetadata metadata) {
        bands.clear();
        if (inputAudioFormat == AudioFormat.NOT_SET) return;
        for (int i = 0; i < FREQUENCIES.length; i++) {
            if (gains[i] != 0 && FREQUENCIES[i] < inputAudioFormat.sampleRate / 2.0) {
                bands.add(new Band(FREQUENCIES[i], gains[i], inputAudioFormat.sampleRate, inputAudioFormat.channelCount));
            }
        }
    }

    @Override public void queueInput(ByteBuffer input) {
        // Media3 can pass its shared empty buffer when draining the pipeline.
        if (!input.hasRemaining()) return;
        ByteBuffer output = replaceOutputBuffer(input.remaining());
        int channels = inputAudioFormat.channelCount;
        if (bands.isEmpty()) {
            output.put(input).flip();
            return;
        }
        while (input.remaining() >= channels * Short.BYTES) {
            for (int channel = 0; channel < channels; channel++) {
                double sample = input.getShort();
                for (Band band : bands) sample = band.process(sample, channel);
                output.putShort((short)Math.round(Math.max(Short.MIN_VALUE, Math.min(Short.MAX_VALUE, sample))));
            }
        }
        output.flip();
    }

    private static final class Band {
        final double b0, b1, b2, a1, a2;
        final double[] state1, state2;

        Band(int hz, double db, int rate, int channels) {
            double amplitude = Math.pow(10, db / 40);
            double omega = 2 * Math.PI * hz / rate;
            double alpha = Math.sin(omega) / 2; // Q = 1, matching the Web Audio EQ.
            double a0 = 1 + alpha / amplitude;
            b0 = (1 + alpha * amplitude) / a0;
            b1 = -2 * Math.cos(omega) / a0;
            b2 = (1 - alpha * amplitude) / a0;
            a1 = b1;
            a2 = (1 - alpha / amplitude) / a0;
            state1 = new double[channels];
            state2 = new double[channels];
        }

        double process(double sample, int channel) {
            double filtered = sample * b0 + state1[channel];
            state1[channel] = sample * b1 - filtered * a1 + state2[channel];
            state2[channel] = sample * b2 - filtered * a2;
            return filtered;
        }
    }
}
