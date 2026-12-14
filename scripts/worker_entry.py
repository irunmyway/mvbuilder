from multiprocessing import freeze_support

if __name__ == "__main__":
    freeze_support()
    from mvbuild.desktop_worker import main
    raise SystemExit(main())
