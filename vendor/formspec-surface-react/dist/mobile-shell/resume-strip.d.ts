/** @filedesc A ruled orientation strip for returning to a saved position. */
export interface ResumeStripProps {
    /** A phrase such as "3 days ago". */
    lastHere: string;
    /** The form, section, or line where work stopped. */
    leftOffIn: string;
    onResume: () => void;
    resumeLabel?: string;
    className?: string;
}
export declare function ResumeStrip({ lastHere, leftOffIn, onResume, resumeLabel, className, }: ResumeStripProps): import("react/jsx-runtime").JSX.Element;
