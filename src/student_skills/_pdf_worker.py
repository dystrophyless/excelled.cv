"""Standalone PDFium worker; stdin is the file, stdout is a page count or a fixed token."""

import sys


def main() -> None:
    if sys.platform == "linux":
        import resource

        # Install the limits before reading stdin or importing PDFium. A preexec_fn in the
        # multithreaded web process could deadlock between fork and exec.
        memory = 512 * 1024 * 1024
        resource.setrlimit(resource.RLIMIT_AS, (memory, memory))
        resource.setrlimit(resource.RLIMIT_CPU, (10, 10))

    import pypdfium2
    from pypdfium2.raw import FPDF_ERR_PASSWORD

    try:
        with pypdfium2.PdfDocument(sys.stdin.buffer.read()) as document:
            print(len(document))
    except pypdfium2.PdfiumError as error:
        print("protected" if error.err_code == FPDF_ERR_PASSWORD else "unreadable")


if __name__ == "__main__":
    main()
