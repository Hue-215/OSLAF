# Isolated launcher for the figure conversion tools (docs/content-schema.md, "Isolation of the conversion").
#
#   python -I sandbox.py [--ready-fd FD] [--read PATH]... [--write PATH]... -- COMMAND [ARG]...
#
# Restricts this process with Landlock (file system, TCP, scopes) and seccomp (sockets, io_uring, keyrings,
# changes of file attributes), then execs COMMAND. The restrictions are inherited by COMMAND and its child processes.
# Exits with status 125 and a reason on stderr when the process cannot be isolated.
# With --ready-fd, writes READY to FD and closes it after the restrictions are applied and before exec,
# so that the caller can tell a failure of this script from the same exit status of the tool.
# Comments are in English like the matplotlib runner in render.ts, which tests/unit/messages.test.ts checks.
import ctypes
import os
import platform
import shutil
import stat
import struct
import subprocess
import sys

UNAVAILABLE = 125


def fail(reason):
    sys.stderr.write(f"Cannot isolate the figure conversion: {reason}\n")
    sys.exit(UNAVAILABLE)


if platform.system() != "Linux":
    fail(f"Landlock is only available on Linux (this system is {platform.system()})")

# (AUDIT_ARCH, denied system calls, has x32 ABI). Landlock does not restrict changes of file attributes
# (mode, owner, extended attributes, times) at all, so they are denied here (also in the work directory).
# socketpair is allowed: it cannot reach anything outside the process tree
ARCHITECTURES = {
    "x86_64": (
        0xC000003E,
        {
            # socket, io_uring_setup, add_key, request_key, keyctl
            41: "EACCES", 425: "EACCES", 248: "EACCES", 249: "EACCES", 250: "EACCES",
            # chmod, fchmod, fchmodat, fchmodat2
            90: "EPERM", 91: "EPERM", 268: "EPERM", 452: "EPERM",
            # chown, fchown, lchown, fchownat
            92: "EPERM", 93: "EPERM", 94: "EPERM", 260: "EPERM",
            # setxattr, lsetxattr, fsetxattr, removexattr, lremovexattr, fremovexattr, setxattrat, removexattrat
            188: "EPERM", 189: "EPERM", 190: "EPERM", 197: "EPERM", 198: "EPERM", 199: "EPERM", 463: "EPERM", 466: "EPERM",
            # utime, utimes, futimesat, utimensat
            132: "EPERM", 235: "EPERM", 261: "EPERM", 280: "EPERM",
        },
        True,
    ),
    "aarch64": (
        0xC00000B7,
        {
            # socket, io_uring_setup, add_key, request_key, keyctl
            198: "EACCES", 425: "EACCES", 217: "EACCES", 218: "EACCES", 219: "EACCES",
            # fchmod, fchmodat, fchmodat2
            52: "EPERM", 53: "EPERM", 452: "EPERM",
            # fchownat, fchown
            54: "EPERM", 55: "EPERM",
            # setxattr, lsetxattr, fsetxattr, removexattr, lremovexattr, fremovexattr, setxattrat, removexattrat
            5: "EPERM", 6: "EPERM", 7: "EPERM", 14: "EPERM", 15: "EPERM", 16: "EPERM", 463: "EPERM", 466: "EPERM",
            # utimensat
            88: "EPERM",
        },
        False,
    ),
}
MACHINE = platform.machine()
if MACHINE not in ARCHITECTURES:
    fail(f"the architecture {MACHINE} is not supported (x86_64 and aarch64 are supported)")

libc = ctypes.CDLL(None, use_errno=True)
libc.syscall.restype = ctypes.c_long
libc.prctl.restype = ctypes.c_int


def errno_text():
    return os.strerror(ctypes.get_errno())


# Landlock (include/uapi/linux/landlock.h). The system call numbers are shared by x86_64 and aarch64
SYS_LANDLOCK_CREATE_RULESET, SYS_LANDLOCK_ADD_RULE, SYS_LANDLOCK_RESTRICT_SELF = 444, 445, 446
LANDLOCK_CREATE_RULESET_VERSION = 1
LANDLOCK_RULE_PATH_BENEATH = 1
FS_EXECUTE, FS_WRITE_FILE, FS_READ_FILE, FS_READ_DIR = 1 << 0, 1 << 1, 1 << 2, 1 << 3
FS_REFER, FS_TRUNCATE, FS_IOCTL_DEV = 1 << 13, 1 << 14, 1 << 15
NET_BIND_TCP, NET_CONNECT_TCP = 1 << 0, 1 << 1
SCOPE_ABSTRACT_UNIX_SOCKET, SCOPE_SIGNAL = 1 << 0, 1 << 1
# Rights that apply to files (not directories). A rule for a file may only contain these
FILE_RIGHTS = FS_EXECUTE | FS_WRITE_FILE | FS_READ_FILE | FS_TRUNCATE | FS_IOCTL_DEV
READ_RIGHTS = FS_EXECUTE | FS_READ_FILE | FS_READ_DIR
# ABI 3 is required: before it, truncate(2) on files outside the allowed paths is not restricted
MINIMUM_ABI = 3

PR_SET_NO_NEW_PRIVS = 38


def no_new_privs():
    if libc.prctl(PR_SET_NO_NEW_PRIVS, 1, 0, 0, 0) != 0:
        fail(f"PR_SET_NO_NEW_PRIVS failed ({errno_text()})")


def landlock(reads, writes):
    abi = libc.syscall(SYS_LANDLOCK_CREATE_RULESET, None, ctypes.c_size_t(0), ctypes.c_uint32(LANDLOCK_CREATE_RULESET_VERSION))
    if abi < 0:
        fail(f"Landlock is not available ({errno_text()}). Linux 6.2 or later with Landlock enabled is required")
    if abi < MINIMUM_ABI:
        fail(f"Landlock ABI {abi} is too old. Linux 6.2 or later (Landlock ABI {MINIMUM_ABI}) is required")

    # Handle every file system right of the ABI, so that anything not allowed below is denied
    handled_fs = (1 << 13) - 1 | FS_REFER | FS_TRUNCATE
    if abi >= 5:
        handled_fs |= FS_IOCTL_DEV
    attr = struct.pack("=Q", handled_fs)
    if abi >= 4:
        attr += struct.pack("=Q", NET_BIND_TCP | NET_CONNECT_TCP)
    if abi >= 6:
        attr += struct.pack("=Q", SCOPE_ABSTRACT_UNIX_SOCKET | SCOPE_SIGNAL)
    attr_buffer = ctypes.create_string_buffer(attr, len(attr))
    ruleset = libc.syscall(SYS_LANDLOCK_CREATE_RULESET, attr_buffer, ctypes.c_size_t(len(attr)), ctypes.c_uint32(0))
    if ruleset < 0:
        fail(f"landlock_create_ruleset failed ({errno_text()})")

    def allow(path, rights, required):
        try:
            fd = os.open(path, os.O_PATH | os.O_CLOEXEC)
        except FileNotFoundError:
            # A system path that does not exist on this system has nothing to allow
            if required:
                fail(f"the path {path} given by the caller does not exist")
            return
        except OSError as error:
            if required:
                fail(f"cannot open the path {path} given by the caller ({error})")
            return
        try:
            if not stat.S_ISDIR(os.fstat(fd).st_mode):
                rights &= FILE_RIGHTS
            rule = struct.pack("=Qi", rights & handled_fs, fd)
            rule_buffer = ctypes.create_string_buffer(rule, len(rule))
            if libc.syscall(SYS_LANDLOCK_ADD_RULE, ruleset, ctypes.c_int(LANDLOCK_RULE_PATH_BENEATH), rule_buffer, ctypes.c_uint32(0)) < 0:
                fail(f"landlock_add_rule failed for {path} ({errno_text()})")
        finally:
            os.close(fd)

    for path, required in reads:
        allow(path, READ_RIGHTS, required)
    for path in writes:
        allow(path, handled_fs, True)
    no_new_privs()
    if libc.syscall(SYS_LANDLOCK_RESTRICT_SELF, ruleset, ctypes.c_uint32(0)) < 0:
        fail(f"landlock_restrict_self failed ({errno_text()})")
    os.close(ruleset)


# seccomp (include/uapi/linux/seccomp.h, filter.h)
PR_SET_SECCOMP, SECCOMP_MODE_FILTER = 22, 2
BPF_LD_W_ABS, BPF_JEQ_K, BPF_JGE_K, BPF_RET_K = 0x20, 0x15, 0x35, 0x06
SECCOMP_RET_KILL_PROCESS, SECCOMP_RET_ALLOW, SECCOMP_RET_ERRNO = 0x80000000, 0x7FFF0000, 0x00050000
ERRNO = {"EPERM": 1, "EACCES": 13}
X32_SYSCALL_BIT = 0x40000000
OFFSET_NR, OFFSET_ARCH = 0, 4


class SockFprog(ctypes.Structure):
    _fields_ = [("len", ctypes.c_ushort), ("filter", ctypes.c_void_p)]


def seccomp():
    arch, denied, has_x32 = ARCHITECTURES[MACHINE]
    program = [
        # Kill system calls of other architectures (such as i386 on x86_64), whose numbers differ
        (BPF_LD_W_ABS, 0, 0, OFFSET_ARCH),
        (BPF_JEQ_K, 1, 0, arch),
        (BPF_RET_K, 0, 0, SECCOMP_RET_KILL_PROCESS),
        (BPF_LD_W_ABS, 0, 0, OFFSET_NR),
    ]
    if has_x32:
        program += [(BPF_JGE_K, 0, 1, X32_SYSCALL_BIT), (BPF_RET_K, 0, 0, SECCOMP_RET_KILL_PROCESS)]
    for number, error in denied.items():
        program += [(BPF_JEQ_K, 0, 1, number), (BPF_RET_K, 0, 0, SECCOMP_RET_ERRNO | ERRNO[error])]
    program.append((BPF_RET_K, 0, 0, SECCOMP_RET_ALLOW))
    raw = b"".join(struct.pack("=HBBI", *instruction) for instruction in program)
    raw_buffer = ctypes.create_string_buffer(raw, len(raw))
    fprog = SockFprog(len(program), ctypes.addressof(raw_buffer))
    no_new_privs()
    if libc.prctl(PR_SET_SECCOMP, SECCOMP_MODE_FILTER, ctypes.byref(fprog), 0, 0) != 0:
        fail(f"seccomp failed ({errno_text()})")


SYSTEM_READS = ["/usr", "/bin", "/sbin", "/lib", "/lib32", "/lib64", "/etc/ld.so.cache", "/etc/fonts", "/etc/texmf", "/dev/urandom"]
TEX_VARIABLES = ["TEXMFDIST", "TEXMFMAIN", "TEXMFLOCAL", "TEXMFSYSVAR", "TEXMFSYSCONFIG"]


def executable_directory(name):
    path = shutil.which(name)
    return [os.path.dirname(os.path.realpath(path))] if path else []


def tex_directories():
    kpsewhich = shutil.which("kpsewhich")
    if not kpsewhich:
        return []
    paths = []
    # kpsewhich prints only the last of several -var-value options, so query them one by one
    for name in TEX_VARIABLES:
        result = subprocess.run([kpsewhich, f"-var-value={name}"], capture_output=True, text=True)
        paths += [path for path in result.stdout.strip().split(":") if path.startswith("/")]
    return paths


USAGE = "Usage: sandbox.py [--ready-fd FD] [--read PATH]... [--write PATH]... -- COMMAND [ARG]..."


def parse(arguments):
    if "--" not in arguments:
        fail(USAGE)
    separator = arguments.index("--")
    options, command = arguments[:separator], arguments[separator + 1 :]
    if not command or len(options) % 2 != 0:
        fail(USAGE)
    reads, writes, ready_fd = [], [], None
    for option, value in zip(options[::2], options[1::2]):
        if option == "--read":
            reads.append(value)
        elif option == "--write":
            writes.append(value)
        elif option == "--ready-fd" and value.isdigit():
            ready_fd = int(value)
        else:
            fail(f"unknown option {option} ({USAGE})")
    return reads, writes, ready_fd, command


def notify_ready(fd):
    """Tells the caller that the restrictions are applied. The caller requested it, so a failure is fatal"""
    if fd is None:
        return
    try:
        if os.write(fd, b"READY") != len(b"READY"):
            fail(f"could not write the ready notification to fd {fd}")
    except OSError as error:
        fail(f"could not write the ready notification to fd {fd} ({error})")
    finally:
        # Do not pass the notification fd to the tool, which could otherwise forge it
        try:
            os.close(fd)
        except OSError:
            pass


def main():
    given_reads, writes, ready_fd, command = parse(sys.argv[1:])
    # Paths given by the caller must exist. Other paths are allowed only when they exist on this system
    reads = [(path, True) for path in given_reads]
    optional = [*SYSTEM_READS, sys.prefix, sys.base_prefix, sys.exec_prefix, *[path for path in sys.path if path]]
    optional += tex_directories() + executable_directory(command[0]) + executable_directory("kpsewhich")
    reads += [(path, False) for path in optional]
    landlock(reads, [*writes, "/dev/null"])
    seccomp()
    notify_ready(ready_fd)
    try:
        os.execvp(command[0], command)
    except OSError as error:
        sys.exit(f"Cannot run {command[0]}: {error}")


main()
